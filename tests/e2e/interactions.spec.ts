import { expect, test } from "@playwright/test";

test.describe("practice interactions", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("cp-guided-done", "1");
    });
  });

  test("shows a clear offline message and pauses submission", async ({ page, context }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /Start sparring/i }).click();
    await page.getByRole("textbox", { name: "Your answer" }).fill("I led a migration.");
    await expect(page.getByRole("button", { name: /Spar with me/i })).toBeEnabled();

    await context.setOffline(true);
    await expect(page.getByText(/You're offline\. Reconnect to spar/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /Spar with me/i })).toBeDisabled();

    await context.setOffline(false);
    await expect(page.getByText(/You're offline\. Reconnect to spar/i)).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Spar with me/i })).toBeEnabled();
  });

  test("keeps interactive touch targets at least 44px", async ({ page }) => {
    await page.route("/api/session", (route) => route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({ requestId: "req-s", sessionId: "s1", createdAt: Date.now() }),
    }));
    await page.route("/api/start", (route) => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        requestId: "req-start",
        scenario: "interview",
        difficulty: "standard",
        languageCode: "en-IN",
        question: "Walk me through a trade-off you handled.",
        source: "picked",
        audioBase64: null,
        audioMime: null,
        audioWarning: null,
      }),
    }));
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto("/");
    await page.getByRole("button", { name: /Start sparring/i }).click();
    const targets = await page.locator("button:not(:disabled), a.icon-btn, input[type=range]").evaluateAll((els) =>
      els.map((el) => {
        const box = el.getBoundingClientRect();
        return { label: el.getAttribute("aria-label") ?? el.textContent?.trim() ?? el.tagName, w: box.width, h: box.height };
      }),
    );
    expect(targets.length).toBeGreaterThan(0);
    for (const t of targets) {
      expect(t.h, `${t.label} height`).toBeGreaterThanOrEqual(44);
      if (!t.label.includes("Clear session") && !t.label.includes("Components") && !t.label.includes("mode")) {
        expect(t.w, `${t.label} width`).toBeGreaterThanOrEqual(44);
      }
    }
  });

  test("slides the scenario tab highlight and keeps clear session dialog keyboard accessible", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /Start sparring/i }).click();
    await page.getByRole("button", { name: /Round settings/i }).click();
    const group = page.getByRole("group", { name: "Scenario" });
    const indicator = page.locator(".tabs-indicator");
    const before = await indicator.evaluate((el) => getComputedStyle(el).transform);
    await group.getByRole("button", { name: "Salary talk" }).click();
    await expect(group.getByRole("button", { name: "Salary talk" })).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => indicator.evaluate((el) => getComputedStyle(el).transform)).not.toBe(before);

    await page.getByRole("button", { name: "Open menu" }).click();
    await page.getByRole("menuitem", { name: "Clear session" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });
});

test("component preview exposes all 20 components in 8 states without width shift on loading", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/components");
  for (const state of ["default", "hover", "pressed", "focus", "loading", "disabled", "success", "error"]) {
    await expect(page.getByText(state, { exact: true }).first()).toBeVisible();
  }
  // Original 13 + 7 new components (QuestionCard, MicCheck, RoundProgress, ScoreTrend, RetryCompare, ReportActions, ShortcutsHelp).
  expect(await page.locator("section.preview-section").count()).toBe(20);
  for (const name of ["QuestionCard", "MicCheck", "RoundProgress", "ScoreTrend", "RetryCompare", "ReportActions", "ShortcutsHelp"]) {
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  }
  const buttonSection = page.locator("section[aria-labelledby='preview-Button']");
  const defaultBtn = buttonSection.locator(".preview-cell").nth(0).locator("button");
  const loadingBtn = buttonSection.locator(".preview-cell").nth(4).locator("button");
  const widthA = (await defaultBtn.boundingBox())?.width ?? 0;
  const widthB = (await loadingBtn.boundingBox())?.width ?? 0;
  expect(Math.abs(widthA - widthB)).toBeLessThanOrEqual(1);
});

test("unknown routes render the 404 page", async ({ page }) => {
  await page.goto("/this-route-does-not-exist");
  await expect(page.getByRole("heading", { name: /That page went off-script/i })).toBeVisible();
  await expect(page.getByRole("link", { name: /Back to CounterPitch/i })).toBeVisible();
});
