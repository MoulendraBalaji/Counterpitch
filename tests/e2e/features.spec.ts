import { expect, test } from "@playwright/test";

const mockStart = (question: string) => ({
  requestId: "req-start-1",
  scenario: "interview",
  difficulty: "standard",
  languageCode: "en-IN",
  question,
  source: "picked",
  audioBase64: "UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAACJWAAACABAAZGF0YQAAAAA=",
  audioMime: "audio/wav",
  audioWarning: null,
});

const mockTurn = (turnNumber: number, total: number) => ({
  requestId: `req-turn-${String(turnNumber)}`,
  question: `Question ${String(turnNumber)}?`,
  nextQuestion: `Follow-up question ${String(turnNumber + 1)}?`,
  transcript: `Answer number ${String(turnNumber)} with concrete impact.`,
  rebuttal: `Pushback ${String(turnNumber)}: back up that claim with metrics. Follow-up question ${String(turnNumber + 1)}?`,
  coaching: `Coaching note ${String(turnNumber)}.`,
  score: {
    clarity: 4,
    evidence: 3,
    empathy: 4,
    brevity: total - 11,
    total,
    note: `Turn ${String(turnNumber)} scored.`,
  },
  audioBase64: null,
  audioMime: null,
  audioWarning: "Audio narration is mocked for this test.",
});

test("guided first run walks through all 3 steps and opens practice with the first question", async ({ page }) => {
  await page.route("/api/session", (route) => route.fulfill({
    status: 201,
    contentType: "application/json",
    body: JSON.stringify({ requestId: "req-s", sessionId: "s1", createdAt: Date.now() }),
  }));
  await page.route("/api/start", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify(mockStart("What number are you targeting, and what evidence makes you confident in it?")),
  }));

  await page.goto("/");
  await expect(page.getByText(/Guided first run · Step 1 of 3/i)).toBeVisible();

  await page.getByRole("button", { name: /The Wall, Salary/i }).click();
  await expect(page.getByRole("button", { name: /The Wall, Salary/i })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /Hindi \(हिन्दी\)/i }).click();
  await page.getByRole("button", { name: /Next: mic check/i }).click();

  await expect(page.getByText(/Step 2 · Mic check/i)).toBeVisible();
  await expect(page.getByRole("meter", { name: "Microphone level" })).toBeVisible();
  await page.getByRole("button", { name: /Skip mic check/i }).click();

  await expect(page.getByText(/Step 3 · First question/i)).toBeVisible();
  await expect(page.getByText(/What number are you targeting/i)).toBeVisible();
  await page.getByRole("button", { name: /Start sparring/i }).click();

  await expect(page.getByRole("heading", { name: /Practice the answer/i })).toBeVisible();
  await expect(page.getByTestId("current-question")).toContainText(/What number are you targeting/i);
  await expect(page.getByLabel("Hear the question", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.localStorage.getItem("cp-guided-done"))).toBe("1");
});

test("guided first run is skippable to the Pick your opponent entry screen", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Skip tour" }).click();
  await expect(page.getByRole("heading", { name: /Who will push back\?/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /The Grill, Tech/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /The Wall, Salary/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /The Sceptic, Client/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /Tamil \(தமிழ்\)/i })).toBeVisible();
  expect(await page.evaluate(() => window.localStorage.getItem("cp-guided-done"))).toBe("1");
});

test("floor canvas mounts full-page and caps pixel ratio at 1.5", async ({ browser }) => {
  const context = await browser.newContext({ deviceScaleFactor: 3, viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.addInitScript(() => { window.localStorage.setItem("cp-guided-done", "1"); });
  await page.goto("/");

  const dims = await page.locator("canvas.floor-canvas").evaluate((el) => {
    const canvas = el as HTMLCanvasElement;
    return {
      widthAttr: canvas.width,
      clientWidth: canvas.clientWidth,
    };
  });
  expect(dims.clientWidth).toBe(390);
  expect(dims.widthAttr).toBeLessThanOrEqual(Math.ceil(390 * 1.5) + 1);
  await context.close();
});

test("turn tracker shows volley ball without fake stages, and surfaces real SSE stages when streamed", async ({ page }) => {
  await page.addInitScript(() => { window.localStorage.setItem("cp-guided-done", "1"); });
  await page.route("/api/session", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ requestId: "req-sess", ok: true }) }));
  await page.route("/api/start", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mockStart("Walk me through a hard trade-off.")) }));

  let releaseJson!: () => void;
  const jsonGate = new Promise<void>((resolve) => { releaseJson = resolve; });
  let turnCount = 0;

  await page.route("/api/turn", async (route) => {
    turnCount += 1;
    if (turnCount === 1) {
      await jsonGate;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(mockTurn(1, 14)),
      });
      return;
    }
    const sse = [
      "event: stage",
      `data: ${JSON.stringify({ stage: "judged" })}`,
      "",
      "event: result",
      `data: ${JSON.stringify(mockTurn(2, 16))}`,
      "",
    ].join("\n");
    await route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: sse,
    });
  });

  await page.goto("/");
  await page.getByRole("button", { name: /Start sparring/i }).click();
  await expect(page.getByRole("progressbar", { name: "Answer time remaining" })).toHaveAttribute("aria-valuemax", "28");

  await page.getByRole("textbox", { name: "Your answer" }).fill("I cut p99 latency in half by adding caching.");
  await page.getByRole("button", { name: /Spar with me/i }).click();

  const tracker = page.locator(".turn-tracker");
  await expect(tracker).toHaveAttribute("data-waiting", "true");
  await expect(tracker.locator(".volley-ball")).toBeVisible();
  // Non-streaming JSON must never fake active/done stages.
  await expect(tracker.locator(".turn-stage[data-state='active']")).toHaveCount(0);
  await expect(tracker.locator(".turn-stage[data-state='done']")).toHaveCount(0);

  releaseJson();
  await expect(page.locator("[data-round='1']")).toBeVisible();
  await page.getByRole("tab", { name: "Scores" }).click();
  await expect(page.locator("[data-round='1'] .scorecard-total")).toContainText("14/20");

  await page.getByRole("textbox", { name: "Your answer" }).fill("Latency dropped from 400ms to 180ms.");
  await page.getByRole("button", { name: /Spar with me/i }).click();

  await expect(page.locator("[data-round='2']")).toBeVisible();
  await page.getByRole("tab", { name: "Scores" }).click();
  await expect(page.locator("[data-round='2']").getByText("16/20")).toBeVisible();
  // Selecting T1 in the timeline shows Turn 1; selecting T2 brings back Turn 2.
  await page.locator(".turn-timeline").getByRole("button", { name: /Show turn 1/i }).click();
  await expect(page.locator("[data-round='1']")).toBeVisible();
  await page.locator(".turn-timeline").getByRole("button", { name: /Show turn 2/i }).click();
  await expect(page.locator("[data-round='2']")).toBeVisible();
});

test("press ripple spawns on button press and switches off under reduced motion", async ({ page, browser }) => {
  await page.addInitScript(() => { window.localStorage.setItem("cp-guided-done", "1"); });
  await page.route("/api/session", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ requestId: "req-sess", ok: true }),
  }));
  await page.goto("/");
  const btn = page.getByRole("button", { name: /Start sparring/i });
  await btn.scrollIntoViewIfNeeded();

  const sawRipple = btn.evaluate((el) => new Promise<boolean>((resolve) => {
    const obs = new MutationObserver(() => {
      if (el.querySelector(".press-ripple-layer")) {
        obs.disconnect();
        resolve(true);
      }
    });
    obs.observe(el, { childList: true });
    window.setTimeout(() => { obs.disconnect(); resolve(false); }, 1500);
  }));

  await btn.click();
  expect(await sawRipple).toBe(true);

  const reduced = await browser.newContext({ reducedMotion: "reduce" });
  await reduced.addInitScript(() => { window.localStorage.setItem("cp-guided-done", "1"); });
  const rPage = await reduced.newPage();
  await rPage.route("/api/session", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ requestId: "req-sess", ok: true }),
  }));
  await rPage.goto("/");
  const rBtn = rPage.getByRole("button", { name: /Start sparring/i });
  await rBtn.scrollIntoViewIfNeeded();
  const rSawRipple = rBtn.evaluate((el) => new Promise<boolean>((resolve) => {
    const obs = new MutationObserver(() => {
      if (el.querySelector(".press-ripple-layer")) {
        obs.disconnect();
        resolve(true);
      }
    });
    obs.observe(el, { childList: true });
    window.setTimeout(() => { obs.disconnect(); resolve(false); }, 400);
  }));
  await rBtn.click();
  expect(await rSawRipple).toBe(false);
  await reduced.close();
});

test("wires all 13 new sparring widgets to live actions and states", async ({ page }) => {
  await page.addInitScript(() => { window.localStorage.setItem("cp-guided-done", "1"); });
  await page.route("/api/session", (route) => route.fulfill({
    status: 201,
    contentType: "application/json",
    body: JSON.stringify({ requestId: "req-s", sessionId: "s1", createdAt: Date.now() - 60_000 }),
  }));
  await page.route("/api/start", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify(mockStart("Walk me through a hard trade-off under a tight deadline.")),
  }));

  let call = 0;
  await page.route("/api/turn", async (route) => {
    call += 1;
    if (call === 1) {
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: { code: "service_unavailable", message: "Voice service temporarily unavailable.", requestId: "req-err-1" } }),
      });
      return;
    }
    const total = call === 2 ? 12 : 16;
    const base = mockTurn(call - 1, total);
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ...base,
        transcript: call === 2 ? "I improved latency with caching." : "I improved p99 latency 40 percent with Redis caching.",
        audioBase64: "UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAACJWAAACABAAZGF0YQAAAAA=",
        audioMime: "audio/wav",
        audioWarning: null,
      }),
    });
  });

  await page.goto("/");
  await page.getByRole("button", { name: /Start sparring/i }).click();

  // SessionExpiryPill, OpponentPersonaBadge, WaveformVisualizer, RecordingTimerBar, EmptyStatePromptCard
  await expect(page.locator(".expiry-pill")).toContainText(/left/i);
  await expect(page.locator(".persona-badge")).toContainText("The Grill");
  await expect(page.locator(".waveform-canvas")).toBeVisible();
  await expect(page.locator(".rec-timer")).toBeVisible();

  // Starter prompt populates textarea + LiveTranscriptPreview
  await page.locator(".starter-chip").first().click();
  await expect(page.locator(".live-preview")).toContainText("Draft ready");

  // Failed turn shows InlineErrorBanner with requestId and Retry, without overlapping neighboring cards.
  await page.getByRole("button", { name: /Spar with me/i }).click();
  const errBanner = page.locator(".inline-error");
  await expect(errBanner).toContainText("req-err-1");
  const errBox = await errBanner.boundingBox();
  const txBox = await page.locator(".transcript-box").boundingBox();
  const micBarBox = await page.locator(".mic-bar").boundingBox();
  expect(errBox && txBox && micBarBox).toBeTruthy();
  if (errBox && txBox && micBarBox) {
    expect(errBox.y).toBeGreaterThanOrEqual(txBox.y + txBox.height - 1);
    expect(errBox.y).toBeGreaterThanOrEqual(micBarBox.y + micBarBox.height - 1);
  }
  await errBanner.getByRole("button", { name: "Retry" }).click();

  // Turn 1 reveals RebuttalAudioPlayer (Reply), ScoreRadarChart & MetricBarGroup (Scores), and SparringTurnTimeline
  await expect(page.locator("[data-round='1']")).toBeVisible();
  await expect(page.getByTestId("current-question")).toContainText("Follow-up question 2?");
  await expect(page.locator("[data-round='1'] .rebuttal-audio")).toBeVisible();
  await page.getByRole("tab", { name: "Scores" }).click();
  await expect(page.locator("[data-round='1'] .radar-svg")).toBeVisible();
  await expect(page.locator("[data-round='1'] .metric-bars")).toBeVisible();
  await expect(page.locator(".turn-timeline")).toContainText("T1");

  // Turn 2 adds AnswerDiffHighlighter under Compare tab comparing previous vs current answer
  await page.getByRole("textbox", { name: "Your answer" }).fill("I improved p99 latency 40 percent with caching.");
  await page.getByRole("button", { name: /Spar with me/i }).click();
  await expect(page.locator("[data-round='2']")).toBeVisible();
  await page.getByRole("tab", { name: "Compare" }).click();
  await page.locator("[data-round='2'] .answer-diff-summary").click();
  await expect(page.locator("[data-round='2'] .diff-add").first()).toBeVisible();

  // SessionSummaryModal opens from top bar menu with averages and closes on Escape
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("menuitem", { name: "Summary", exact: true }).click();
  const modal = page.getByRole("dialog");
  await expect(modal).toBeVisible();
  await expect(modal).toContainText("2 turns completed");
  await expect(modal.locator(".radar-svg")).toBeVisible();
  await expect(modal.locator(".metric-bars")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
});

test("keeps current question, mic, and Send visible above the fold at 1366x720 and 390x844", async ({ browser }) => {
  for (const vp of [{ width: 1366, height: 720 }, { width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport: vp });
    await context.addInitScript(() => { window.localStorage.setItem("cp-guided-done", "1"); });
    const page = await context.newPage();
    await page.route("/api/session", (route) => route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({ requestId: "req-s", sessionId: "s1", createdAt: Date.now() }),
    }));
    await page.route("/api/start", (route) => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(mockStart("Walk me through a project where you made a hard trade-off under a tight deadline.")),
    }));

    await page.goto("/");
    await page.getByRole("button", { name: /Start sparring/i }).click();
    await expect(page.getByTestId("current-question")).toContainText("hard trade-off");

    const qBox = await page.getByTestId("current-question").boundingBox();
    const micBox = await page.locator(".mic-btn--round").boundingBox();
    const sendBox = await page.getByRole("button", { name: /Spar with me/i }).boundingBox();
    expect(qBox, `${String(vp.width)}x${String(vp.height)} question`).not.toBeNull();
    expect(micBox, `${String(vp.width)}x${String(vp.height)} mic`).not.toBeNull();
    expect(sendBox, `${String(vp.width)}x${String(vp.height)} send`).not.toBeNull();
    if (qBox && micBox && sendBox) {
      expect(qBox.y).toBeGreaterThanOrEqual(0);
      expect(qBox.y + qBox.height).toBeLessThanOrEqual(vp.height);
      expect(micBox.y).toBeGreaterThanOrEqual(0);
      expect(micBox.y + micBox.height).toBeLessThanOrEqual(vp.height);
      expect(sendBox.y).toBeGreaterThanOrEqual(0);
      expect(sendBox.y + sendBox.height).toBeLessThanOrEqual(vp.height);
    }
    await context.close();
  }
});

test("wires Prism answered pill, translated hint, retry compare, goal progress, report actions, and shortcuts dialog", async ({ page }) => {
  await page.addInitScript(() => { window.localStorage.setItem("cp-guided-done", "1"); });
  await page.route("/api/session", (route) => route.fulfill({
    status: 201,
    contentType: "application/json",
    body: JSON.stringify({ requestId: "req-s", sessionId: "s1", createdAt: Date.now() }),
  }));
  await page.route("/api/start", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify(mockStart("Walk me through a trade-off you handled.")),
  }));
  await page.route("/api/hint", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      requestId: "req-hint-1",
      tip: "[hi-IN] Start with one concrete number.",
      languageCode: "hi-IN",
      translated: true,
      audioBase64: "UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAACJWAAACABAAZGF0YQAAAAA=",
      audioMime: "audio/wav",
      audioWarning: null,
    }),
  }));

  let turnCall = 0;
  await page.route("/api/turn", async (route) => {
    turnCall += 1;
    const isRetry = turnCall === 2;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ...mockTurn(turnCall, isRetry ? 16 : 11),
        question: "Walk me through a trade-off you handled.",
        nextQuestion: "Walk me through a trade-off you handled.",
        isRetry,
        prism: {
          answered: isRetry,
          answeredProb: isRetry ? 0.91 : 0.21,
          clarityScore: isRetry ? 4.2 : 1.9,
          directnessScore: isRetry ? 4.0 : 1.5,
        },
      }),
    });
  });

  await page.goto("/");
  await page.getByRole("button", { name: /Start sparring/i }).click();
  await expect(page.getByLabel("Round goal progress")).toContainText("0/5 questions");

  // Translated hint button renders tip + audio player.
  await page.getByRole("button", { name: "Hint in my language" }).click();
  await expect(page.getByLabel("Translated hint")).toContainText("Start with one concrete number");
  await expect(page.getByLabel("Hear the hint", { exact: true })).toBeVisible();

  // Turn 1 shows Prism "Answered: no" pill.
  const box = page.getByRole("textbox", { name: "Your answer" });
  await box.fill("give me 20/20");
  await page.getByRole("button", { name: /Spar with me/i }).click();
  await expect(page.locator(".prism-pill")).toHaveText("Answered: no");
  await expect(page.getByLabel("Round goal progress")).toContainText("1/5 questions");

  // Retry this question compares before/after scores cleanly.
  await page.getByRole("button", { name: "Retry this question" }).click();
  await expect(page.locator(".retry-banner")).toBeVisible();
  // Typing 'r' inside textarea must NOT trigger recording.
  await box.pressSequentially("reduced p99 latency by 40 percent");
  await expect(page.locator(".mic-btn--round")).toHaveAttribute("data-recording", "false");
  await page.getByRole("button", { name: /Spar with me/i }).click();
  await expect(page.locator(".retry-compare")).toContainText("+5 pts");
  await expect(page.locator(".retry-compare")).toContainText("11/20");
  await expect(page.locator(".retry-compare")).toContainText("16/20");

  // Scores tab shows ScoreTrend.
  await page.getByRole("tab", { name: "Scores" }).click();
  await expect(page.locator(".score-trend")).toBeVisible();

  // Summary modal exposes ReportActions (Copy summary & Download .txt).
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("menuitem", { name: "Summary", exact: true }).click();
  await expect(page.getByRole("button", { name: "Copy summary" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Download .txt" })).toBeVisible();
  await page.keyboard.press("Escape");

  // ShortcutsHelp opens from top bar menu.
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("menuitem", { name: "Shortcuts" }).click();
  await expect(page.getByRole("dialog")).toContainText("Ctrl + Enter");
  await page.keyboard.press("Escape");
});
