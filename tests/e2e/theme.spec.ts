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
