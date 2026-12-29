import { expect, test } from "@playwright/test";

const VIEWPORTS = [
  { name: "360", width: 360, height: 780 },
  { name: "1280", width: 1280, height: 900 },
] as const;

const THEMES = ["light", "dark"] as const;

const COMPONENTS = [
  "Button",
  "MicButton",
  "ScenarioTabs",
  "LanguagePicker",
  "ScoreMeter",
  "TugBar",
  "TranscriptBubble",
  "HintDrawer",
  "Scorecard",
  "Toast",
  "Skeleton",
  "ConfirmDialog",
  "EmptyState",
  "QuestionCard",
  "MicCheck",
  "RoundProgress",
  "ScoreTrend",
  "RetryCompare",
  "ReportActions",
  "ShortcutsHelp",
] as const;

for (const viewport of VIEWPORTS) {
  for (const theme of THEMES) {
    test(`component preview screenshot at ${viewport.name}px ${theme}`, async ({ browser }) => {
      const context = await browser.newContext({
        viewport: { width: viewport.width, height: viewport.height },
        reducedMotion: "reduce",
        colorScheme: theme,
      });
      await context.addInitScript((mode) => {
        window.localStorage.setItem("cp-theme", mode);
      }, theme);
      const page = await context.newPage();
      await page.goto("/components");

      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      for (const name of COMPONENTS) {
        await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(overflow).toBe(false);
      await page.evaluate(async () => { await document.fonts.ready; });

      await page.screenshot({
        path: `screenshots/components-${viewport.name}-${theme}.png`,
        fullPage: true,
        animations: "disabled",
      });
      await context.close();
    });
  }
}

test("home screenshots for entry, guided, and practice at 1280px light and 360px dark", async ({ browser }) => {
  const cases = [
    { name: "1280-light", width: 1280, height: 900, theme: "light" as const },
    { name: "360-dark", width: 360, height: 780, theme: "dark" as const },
  ];
  for (const c of cases) {
    const context = await browser.newContext({
      viewport: { width: c.width, height: c.height },
      reducedMotion: "reduce",
      colorScheme: c.theme,
    });
    await context.addInitScript((mode) => {
      window.localStorage.setItem("cp-theme", mode);
      window.localStorage.setItem("cp-guided-done", "1");
    }, c.theme);
    const page = await context.newPage();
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
        question: "Walk me through a hard trade-off you made under a tight deadline.",
        source: "picked",
        audioBase64: null,
        audioMime: null,
        audioWarning: null,
      }),
    }));
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", c.theme);
    await expect(page.getByRole("heading", { name: /Who will push back\?/i })).toBeVisible();
    await page.evaluate(async () => { await document.fonts.ready; });
    await page.screenshot({
      path: `screenshots/entry-${c.name}.png`,
      fullPage: true,
      animations: "disabled",
    });

    await page.getByRole("button", { name: /Start sparring/i }).click();
    await expect(page.getByRole("heading", { name: /Practice the answer/i })).toBeVisible();
    await expect(page.getByTestId("current-question")).toContainText(/hard trade-off/i);
    await page.evaluate(async () => { await document.fonts.ready; });
    await page.screenshot({
      path: `screenshots/home-${c.name}.png`,
      fullPage: true,
      animations: "disabled",
    });
    await context.close();
  }
});
