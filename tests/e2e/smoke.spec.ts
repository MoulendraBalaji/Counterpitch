import { expect, test } from "@playwright/test";

test("renders entry screen, enters practice, switches theme, and keeps controls reachable", async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem("cp-guided-done", "1");
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Who will push back\?/i })).toBeVisible();
  await page.getByRole("button", { name: /Start sparring/i }).click();

  await expect(page.getByRole("heading", { name: /Practice the answer/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /Spar with me/i })).toBeDisabled();

  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("menuitem", { name: /Dark mode/i }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("menuitem", { name: /Light mode/i }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

  await page.getByRole("textbox", { name: "Your answer" }).fill("I led a migration that reduced downtime by 30 percent.");
  await expect(page.getByRole("button", { name: /Spar with me/i })).toBeEnabled();
  await page.getByRole("button", { name: /Round settings/i }).click();
  await expect(page.getByRole("group", { name: "Scenario" }).getByRole("button", { name: "Interview" }))
    .toHaveAttribute("aria-pressed", "true");
});

test("fits 360px viewport without horizontal overflow across guided, entry, and practice", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/");
  await expect(page.getByText(/Guided first run/i)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);

  await page.getByRole("button", { name: "Skip tour" }).click();
  await expect(page.getByRole("heading", { name: /Who will push back\?/i })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);

  await page.getByRole("button", { name: /Start sparring/i }).click();
  await expect(page.getByRole("heading", { name: /Practice the answer/i })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
});

test("keeps controls keyboard reachable with visible focus and honors reduced motion", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  await context.addInitScript(() => {
    window.localStorage.setItem("cp-guided-done", "1");
  });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Who will push back\?/i })).toBeVisible();

  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: /Skip to main content/i })).toBeFocused();
  const outline = await page.evaluate(() => {
    const el = document.activeElement;
    return el ? getComputedStyle(el).outlineStyle : "none";
  });
  expect(outline).not.toBe("none");

  const duration = await page.evaluate(() => getComputedStyle(document.body).transitionDuration);
  expect(duration).toMatch(/^(0\.01ms|1e-05s)$/);

  const inactiveTilt = await page.locator(".opponent-card").nth(1).evaluate((el) => getComputedStyle(el).transform);
  expect(inactiveTilt).toBe("none");

  await page.getByRole("button", { name: /Start sparring/i }).click();
  await expect(page.locator(".orb-canvas-wrap")).toHaveAttribute("data-animating", "false");
  await context.close();
});
