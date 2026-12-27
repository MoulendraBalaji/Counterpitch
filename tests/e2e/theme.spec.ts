import { expect, test } from "@playwright/test";

test("applies design tokens, Onest font, navy stage panel, Eyebrow, StackedLines, and keeps root font-size fixed", async ({ page }) => {
  await page.addInitScript(() => { window.localStorage.setItem("cp-guided-done", "1"); });
  await page.goto("/");

  // Verify Onest 400/500 Google Fonts link and zero inline/CDN scripts.
  const fontHref = await page.locator("link[rel='stylesheet'][href*='fonts.googleapis.com']").getAttribute("href");
  expect(fontHref).toContain("Onest:wght@400;500");
  expect(await page.locator("script[src^='http']").count()).toBe(0);
  expect(await page.locator("script:not([src])").count()).toBe(0);

  // Check exact light-mode CSS tokens.
  const tokens = await page.evaluate(() => {
    const s = getComputedStyle(document.documentElement);
    return {
      bg: s.getPropertyValue("--bg").trim().toLowerCase(),
      surface: s.getPropertyValue("--surface").trim().toLowerCase(),
      ink: s.getPropertyValue("--ink").trim().toLowerCase(),
      muted: s.getPropertyValue("--ink-soft").trim().toLowerCase(),
      brand: s.getPropertyValue("--brand").trim().toLowerCase(),
      navy: s.getPropertyValue("--navy").trim().toLowerCase(),
      lightBlue: s.getPropertyValue("--navy-light").trim().toLowerCase(),
      ghost: s.getPropertyValue("--ghost").trim().toLowerCase(),
      hairline: s.getPropertyValue("--line").trim().toLowerCase(),
      radiusCard: s.getPropertyValue("--radius-card").trim(),
      radiusPanel: s.getPropertyValue("--radius-panel").trim(),
      pageInset: s.getPropertyValue("--page-inset").trim(),
    };
  });
  expect(tokens).toMatchObject({
    bg: "#ffffff",
    surface: "#f4f4f4",
    ink: "#0a0a0a",
    muted: "#5d6470",
    brand: "#2563c9",
    navy: "#0f2f63",
    lightBlue: "#5790e6",
    ghost: "#d7dae1",
    hairline: "#e6e8ec",
    radiusCard: "1.5rem",
    radiusPanel: "2rem",
  });
  // CSS minifiers shorten "0.75rem" to ".75rem".
  expect(tokens.pageInset).toMatch(/^0?\.75rem$/);

  // Root font size must NOT scale with vw (breaks zoom & layout).
  await page.setViewportSize({ width: 360, height: 780 });
  const root360 = await page.evaluate(() => getComputedStyle(document.documentElement).fontSize);
  await page.setViewportSize({ width: 1366, height: 720 });
  const root1366 = await page.evaluate(() => getComputedStyle(document.documentElement).fontSize);
  expect(root360).toBe("16px");
  expect(root1366).toBe("16px");

  // Eyebrow, StackedLines, and arrow primary pill present on entry.
  await expect(page.locator(".ui-eyebrow").first()).toBeVisible();
  await expect(page.locator(".stacked-line-inner").first()).toBeVisible();
  await expect(page.locator(".ui-btn--arrow .ui-btn-arrow").first()).toBeVisible();

  // Stage panel in practice is deep navy (#0f2f63).
  await page.getByRole("button", { name: /Start sparring/i }).click();
  const stageBg = await page.locator(".question-card").evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(stageBg).toBe("rgb(15, 47, 99)");
});

test("renders all 11 languages without clipped glyphs at 360px and 1280px", async ({ page }) => {
  await page.addInitScript(() => { window.localStorage.setItem("cp-guided-done", "1"); });
  for (const vp of [{ width: 360, height: 780 }, { width: 1280, height: 900 }]) {
    await page.setViewportSize(vp);
    await page.goto("/");
    const tiles = page.locator(".lang-tile");
    expect(await tiles.count()).toBe(11);

    const results = await tiles.evaluateAll((els) =>
      els.map((tile) => {
        const native = tile.querySelector<HTMLElement>(".lang-native");
        const label = tile.querySelector<HTMLElement>(".lang-label");
        const tileRect = tile.getBoundingClientRect();
        const nativeRect = native?.getBoundingClientRect();
        const labelRect = label?.getBoundingClientRect();
        const nativeStyle = native ? getComputedStyle(native) : null;
        const fontSize = nativeStyle ? parseFloat(nativeStyle.fontSize) : 0;
        const lineHeight = nativeStyle ? parseFloat(nativeStyle.lineHeight) : 0;
        return {
          text: native?.textContent ?? "",
          lang: native?.getAttribute("lang") ?? "",
          nativeClippedX: native ? native.scrollWidth > native.clientWidth + 2 : true,
          nativeClippedY: native ? native.scrollHeight > native.clientHeight + 2 : true,
          outsideTile: nativeRect && labelRect
            ? nativeRect.top < tileRect.top - 1 || labelRect.bottom > tileRect.bottom + 1
            : true,
          lineHeightRatio: fontSize > 0 ? lineHeight / fontSize : 0,
        };
      }),
    );

    for (const r of results) {
      expect(r.nativeClippedX, `${r.lang} (${r.text}) clipped horizontally at ${String(vp.width)}px`).toBe(false);
      expect(r.nativeClippedY, `${r.lang} (${r.text}) clipped vertically at ${String(vp.width)}px`).toBe(false);
      expect(r.outsideTile, `${r.lang} (${r.text}) overflows tile at ${String(vp.width)}px`).toBe(false);
      expect(r.lineHeightRatio, `${r.lang} line-height ratio`).toBeGreaterThanOrEqual(1.4);
    }
  }
});

test("landing page has single Start sparring button, focus-trapped menu overlay, true stats, and footer", async ({ page }) => {
  await page.addInitScript(() => { window.localStorage.setItem("cp-guided-done", "1"); });
  await page.goto("/");

  // Exactly one Start sparring button (no duplicates).
  expect(await page.getByRole("button", { name: /Start sparring/i }).count()).toBe(1);
  await expect(page.getByRole("link", { name: "How it works" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Who will push back?" })).toBeVisible();

  // Numbered How a round works rows + true facts stat band + footer.
  const how = page.locator("#how-it-works");
  for (const label of ["Answer", "Judged", "Push-back", "Retry"]) {
    await expect(how.getByRole("heading", { name: label })).toBeVisible();
  }
  const stats = page.getByLabel("CounterPitch facts");
  await expect(stats).toContainText("3");
  await expect(stats).toContainText("11");
  await expect(stats).toContainText("28 s");
  await expect(page.locator(".landing-footer")).toContainText(/1 hour/i);
  await expect(page.locator(".landing-footer a")).toHaveAttribute("href", /github\.com\/MoulendraBalaji\/Counterpitch/);
  await expect(page.locator(".landing-footer")).toContainText(/Practice only/i);

  // Menu overlay opens, traps focus, and closes on Escape restoring trigger focus.
  const trigger = page.getByRole("button", { name: "Open menu" });
  await trigger.click();
  const overlay = page.getByRole("dialog", { name: "Site navigation" });
  await expect(overlay).toBeVisible();
  await expect(overlay.getByRole("button", { name: "Close menu" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  expect(await overlay.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(overlay).toHaveCount(0);
  await expect(trigger).toBeFocused();

  // OrbCanvas exposes data-animating and data-orb-state.
  await expect(page.locator(".orb-canvas-wrap").first()).toHaveAttribute("data-orb-state", "idle");
});
