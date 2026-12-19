// Shared E2E helpers: seeded accounts, customer login and admin login. Admin
// tests reuse one stored session (ensureAdminSession), so repeat runs do not
// sign in every time. If the disposable database is re-created, delete
// /tmp/e2e-admin-storage-state.json.
import { existsSync } from "node:fs";
import { expect, type Browser, type Locator, type Page } from "@playwright/test";

/**
 * The PDP has an in-flow purchase panel on every screen size and, below lg, a
 * bottom bar that repeats the buttons while the panel's own are out of view.
 * Scrolling to the end guarantees the bar is the one in use on mobile.
 */
export async function scrollForStickyBar(page: Page) {
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
}

export function visibleButton(page: Page, name: RegExp | string): Locator {
  return page.locator("button:visible", { hasText: name }).first();
}

/**
 * Click the PDP's own Add to Cart: the bottom bar's on mobile, so a related
 * product's button is never hit by mistake, and the panel's on desktop.
 */
export async function pdpAddToCart(page: Page) {
  await scrollForStickyBar(page);
  const width = page.viewportSize()?.width ?? 0;
  if (width < 1024) {
    const bar = page.locator("[data-purchase-bar]");
    await expect(bar.getByRole("button", { name: /add to cart/i })).toBeVisible({ timeout: 10000 });
    await bar.getByRole("button", { name: /add to cart/i }).click();
  } else {
    await page.getByRole("button", { name: /add to cart/i }).first().click();
  }
}

/**
 * Sonner toasts pause their auto-dismiss timer while hovered, and on mobile
 * they sit just above the purchase bar. Move the mouse away and wait for them
 * to clear before clicking again.
 */
export async function dismissToasts(page: Page) {
  await page.mouse.move(5, 5);
  await expect(page.locator("li[data-sonner-toast]")).toHaveCount(0, { timeout: 10000 });
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `E2E requires ${name} to be set (seed with SEED_ADMIN_PASSWORD / SEED_CUSTOMER_PASSWORD first — see docs/SEEDING.md).`,
    );
  }
  return value;
}

export const CUSTOMER = { email: "ali.hassan@example.com", password: requiredEnv("SEED_CUSTOMER_PASSWORD") };
export const SARA = { email: "sara.khan@example.com", password: requiredEnv("SEED_CUSTOMER_PASSWORD") };
export const ADMIN = { email: "admin@khareedo.pk", password: requiredEnv("SEED_ADMIN_PASSWORD") };

/** Customer sign-in with a post-login wait (session cookie must settle before navigation). */
export async function customerLogin(page: Page, creds = CUSTOMER) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(creds.email);
  await page.getByLabel("Password").fill(creds.password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL("**/account", { timeout: 15000 });
  await page.waitForLoadState("load");
  await expect(page.getByRole("heading", { name: "My Account", level: 1 })).toBeVisible({ timeout: 15000 });
}

export const ADMIN_STORAGE_STATE = "/tmp/e2e-admin-storage-state.json";

/** Admin sign-in with a post-login wait (waits for the dashboard to render). */
export async function adminLogin(page: Page) {
  await page.goto("/admin/login");
  await page.getByLabel("Email address").fill(ADMIN.email);
  await page.getByLabel("Password").fill(ADMIN.password);
  await page.getByRole("button", { name: /sign in to admin/i }).click();
  await page.waitForURL((url) => url.pathname === "/admin", { timeout: 15000 });
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible({ timeout: 15000 });
}

/**
 * Ensure the shared admin storage state exists and still signs in. Call from a
 * `test.beforeAll` and pair with `test.use({ storageState: ADMIN_STORAGE_STATE })`.
 */
export async function ensureAdminSession(browser: Browser) {
  const context = await browser.newContext({
    storageState: existsSync(ADMIN_STORAGE_STATE) ? ADMIN_STORAGE_STATE : undefined,
  });
  const page = await context.newPage();
  await page.goto("/admin");
  const sessionValid = await page
    .getByRole("heading", { name: "Dashboard" })
    .waitFor({ timeout: 5000 })
    .then(() => true)
    .catch(() => false);
  if (!sessionValid) {
    await adminLogin(page);
    await context.storageState({ path: ADMIN_STORAGE_STATE });
  }
  await context.close();
}
