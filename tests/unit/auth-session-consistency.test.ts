// "I am signed in, but the app still asks me to sign in": the header read the raw
// session cookie while pages and APIs verified the account in the database, so a
// cookie whose account was gone or whose password had changed looked signed in.
// Everything now goes through getSessionUser(), and signed-in visitors are sent
// on from the sign-in pages instead of being asked again.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getServerSession: vi.fn(), findUnique: vi.fn() }));
vi.mock("next-auth", () => ({ getServerSession: mocks.getServerSession }));
vi.mock("@/lib/db", () => ({ db: { user: { findUnique: mocks.findUnique } } }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("@/components/auth/login-form", () => ({ LoginForm: () => null }));
vi.mock("@/components/auth/register-form", () => ({ RegisterForm: () => null }));
vi.mock("@/services/settings.service", () => ({ getCachedSettings: async () => ({}) }));

import { getSessionUser, requireAdmin, requireAdminPage, requireUser } from "@/lib/auth-guard";
import { signedInDestination } from "@/lib/auth-client";
import LoginPage from "@/app/(store)/login/page";
import RegisterPage from "@/app/(store)/register/page";

const iat = Math.floor(Date.now() / 1000) - 600;
const row = (extra = {}) => ({
  id: "u1", email: "a@example.invalid", name: "A", role: "CUSTOMER", passwordChangedAt: null, ...extra,
});
const visit = (page: typeof LoginPage, params = {}) => page({ searchParams: Promise.resolve(params) });

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)]
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getServerSession.mockResolvedValue({ user: { id: "u1", role: "ADMIN" }, iat });
  mocks.findUnique.mockResolvedValue(row());
});

describe("who counts as signed in", () => {
  it("a deleted account, or one whose password changed, is signed out", async () => {
    mocks.findUnique.mockResolvedValueOnce(null);
    expect(await getSessionUser()).toBeNull();
    mocks.findUnique.mockResolvedValueOnce(row({ passwordChangedAt: new Date(iat * 1000 + 1000) }));
    await expect(requireUser()).rejects.toMatchObject({ status: 401 });
  });

  it("no page or component reads the raw session cookie itself", () => {
    const offenders = files("src")
      .filter((file) => /\.tsx?$/.test(file) && !/auth-guard\.ts$/.test(file))
      .filter((file) => /\b(getServerSession|useSession|getRequestSession)\(/.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });
});

describe("sign-in pages for someone already signed in", () => {
  it("go to the requested page, or the account", async () => {
    await expect(visit(LoginPage, { callbackUrl: "/checkout" })).rejects.toThrow("REDIRECT:/checkout");
    await expect(visit(RegisterPage, { callbackUrl: "/account/orders" })).rejects.toThrow("REDIRECT:/account/orders");
    await expect(visit(LoginPage)).rejects.toThrow("REDIRECT:/account");
  });

  it("show the form to guests and to dead sessions, so there is no redirect loop", async () => {
    mocks.getServerSession.mockResolvedValueOnce(null);
    await expect(visit(LoginPage, { callbackUrl: "/account" })).resolves.toBeTruthy();
    mocks.findUnique.mockResolvedValueOnce(null);
    await expect(visit(LoginPage, { callbackUrl: "/account" })).resolves.toBeTruthy();
  });

  it("never leave the site or bounce back to a sign-in page", () => {
    for (const bad of ["https://evil.example/x", "//evil.example", "/login", "/login?callbackUrl=/login", "/register", ["/a", "/b"]]) {
      expect(signedInDestination(bad)).toBe("/account");
    }
  });
});

describe("administrator access", () => {
  it("trusts the role in the database, not the one in the cookie", async () => {
    await expect(requireAdmin()).rejects.toMatchObject({ status: 403 });
    mocks.getServerSession.mockResolvedValueOnce(null);
    await expect(requireAdmin()).rejects.toMatchObject({ status: 401 });
    mocks.findUnique.mockResolvedValueOnce(row({ role: "ADMIN" }));
    await expect(requireAdmin()).resolves.toMatchObject({ role: "ADMIN" });
  });

  it("sends non-admins and dead sessions away from admin pages", async () => {
    await expect(requireAdminPage()).rejects.toThrow("REDIRECT:/admin/login?error=Forbidden");
    mocks.findUnique.mockResolvedValueOnce(row({ role: "ADMIN", passwordChangedAt: new Date() }));
    await expect(requireAdminPage()).rejects.toThrow(/REDIRECT:\/admin\/login$/);
    mocks.findUnique.mockResolvedValueOnce(row({ role: "ADMIN" }));
    await expect(requireAdminPage()).resolves.toMatchObject({ role: "ADMIN" });
  });

  it("every admin page checks it before doing anything else", () => {
    const pages = files(join("src", "app", "admin", "(panel)")).filter((file) => file.endsWith("page.tsx"));
    expect(pages.length).toBeGreaterThan(15);
    for (const file of pages) {
      expect(readFileSync(file, "utf8"), file).toMatch(
        /export default async function \w+\([^]*?\) \{\s+await requireAdminPage\(\);/
      );
    }
  });

  it("every handler under /api/admin checks it", () => {
    const routes = files(join("src", "app", "api", "admin")).filter((file) => file.endsWith("route.ts"));
    expect(routes.length).toBeGreaterThan(20);
    for (const file of routes) {
      const source = readFileSync(file, "utf8");
      const handlers = source.match(/export (?:async function|const) (?:GET|POST|PUT|PATCH|DELETE)\b/g) ?? [];
      const checks = source.match(/await requireAdmin\(\)/g) ?? [];
      expect(handlers.length, file).toBeGreaterThan(0);
      expect(checks.length, file).toBeGreaterThanOrEqual(handlers.length);
    }
  });
});
