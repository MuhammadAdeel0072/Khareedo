// Search, filters and sorting in a real browser, with listing navigations held
// back the way a distant database does. Read-only: no cart, order or account.
import { test, expect, type Page } from "@playwright/test";

const query = (page: Page) => Object.fromEntries(new URL(page.url()).searchParams);

async function slowListing(page: Page) {
  await page.route(/\/products\?.*_rsc/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue().catch(() => {});
  });
}

/** The sidebar on desktop, the filter sheet on mobile. */
async function filters(page: Page) {
  if ((page.viewportSize()?.width ?? 0) < 1024) {
    await page.getByRole("button", { name: /^Filters/ }).click();
    return page.getByRole("dialog");
  }
  return page.getByRole("complementary", { name: "Product filters" });
}

test("the Search button works, also while a search is still loading", async ({ page }) => {
  await page.goto("/products");
  await slowListing(page);
  const form = page.locator('form[role="search"]:visible');
  await form.getByLabel("Search products").fill("bag");
  await form.getByLabel("Search products").press("Enter");
  await form.getByLabel("Search products").fill("watch");
  await form.getByRole("button", { name: "Search" }).click();
  await expect(page.getByRole("heading", { name: 'Results for "watch"' })).toBeVisible();
  await page.reload();
  await expect(form.getByLabel("Search products")).toHaveValue("watch");
});

test("quick filter and sort choices add up, and Clear keeps the search", async ({ page }) => {
  await page.goto("/products?q=watch");
  await slowListing(page);
  const panel = await filters(page);
  const category = panel.getByRole("checkbox", { name: /^Watches/ });
  await category.click();
  await expect(category).toBeChecked({ timeout: 1000 });
  await panel.getByRole("checkbox", { name: /in stock only/i }).click();
  await expect.poll(() => query(page)).toEqual({ q: "watch", category: "watches", instock: "1" });

  await panel.getByRole("slider").last().focus();
  for (let i = 0; i < 20; i++) await page.keyboard.press("ArrowLeft");
  await panel.getByRole("button", { name: "Apply Price" }).click();
  await expect.poll(() => query(page).max).toBeTruthy();

  if (await page.getByRole("dialog").isVisible()) await panel.getByRole("button", { name: /^Show/ }).click();
  await page.getByRole("combobox", { name: "Sort products" }).click();
  await page.getByRole("option", { name: "Price: Low to High" }).click();
  await expect.poll(() => query(page)).toMatchObject({ q: "watch", category: "watches", instock: "1", sort: "price-asc" });
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  const prices = (await page.getByRole("article").allInnerTexts()).map((text) => Number(/Rs\.?\s*([\d,]+)/.exec(text)![1].replace(/,/g, "")));
  expect(prices.length).toBeGreaterThan(1);
  expect(prices).toEqual([...prices].sort((a, b) => a - b));

  await (await filters(page)).getByRole("button", { name: "Clear all filters" }).click();
  await expect.poll(() => query(page)).toEqual({ q: "watch", sort: "price-asc" });
});

test("no horizontal scrolling at the supported widths", async ({ page }) => {
  for (const width of [320, 375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ["/products?q=watch", "/login", "/register"]) {
      await page.goto(path);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${path} at ${width}px`).toBeLessThanOrEqual(0);
    }
  }
});
