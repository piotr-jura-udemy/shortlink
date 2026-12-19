import { expect, test, type Page } from "@playwright/test";

async function previewHeights(page: Page) {
  const previews = page.locator("#how-it-works article > div").locator(":scope > *");
  await expect(previews).toHaveCount(4);

  const heights: number[] = [];
  for (let index = 0; index < 4; index += 1) {
    const box = await previews.nth(index).boundingBox();
    expect(box).not.toBeNull();
    heights.push(box!.height);
  }
  return heights;
}

test("landing feature previews share one height on desktop", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await page.locator("#how-it-works").scrollIntoViewIfNeeded();

  const heights = await previewHeights(page);
  const [first, ...rest] = heights;
  for (const height of rest) {
    expect(height).toBeCloseTo(first, 0);
  }
});

test("landing feature previews share one height on a narrow screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.locator("#how-it-works").scrollIntoViewIfNeeded();

  const heights = await previewHeights(page);
  const [first, ...rest] = heights;
  for (const height of rest) {
    expect(height).toBeCloseTo(first, 0);
  }
});
