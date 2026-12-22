// NextAuth hands back an absolute callbackUrl on the host the visitor is using.
// A Vercel deployment answers on several hosts, so that host can differ from
// the configured one; the destination must survive, and other sites must not.
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ host: "", redirect: vi.fn((to: string) => { throw new Error(`redirect:${to}`); }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: mocks.host, "x-forwarded-proto": "https" }) }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect, useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/auth", () => ({ isGoogleEnabled: () => false }));
vi.mock("@/lib/auth-guard", () => ({ getSessionUser: async () => ({ id: "u1", role: "CUSTOMER" }) }));
vi.mock("@/services/settings.service", () => ({ getCachedSettings: async () => ({}) }));

import LoginPage from "@/app/(store)/login/page";

afterEach(() => vi.unstubAllEnvs());

const visit = (host: string, callbackUrl: string) => {
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("NEXTAUTH_URL", undefined);
  vi.stubEnv("VERCEL_BRANCH_URL", "branch.vercel.app");
  mocks.host = host;
  return LoginPage({ searchParams: Promise.resolve({ callbackUrl }) });
};

describe("login page destination", () => {
  it("keeps the destination on the deployment's own host", async () => {
    await expect(visit("deploy-1.vercel.app", "https://deploy-1.vercel.app/checkout")).rejects.toThrow("redirect:/checkout");
  });
  it("rejects another site and never returns to the login page", async () => {
    await expect(visit("deploy-1.vercel.app", "https://evil.example/checkout")).rejects.toThrow("redirect:/account");
    await expect(visit("deploy-1.vercel.app", "https://deploy-1.vercel.app/login?callbackUrl=/login")).rejects.toThrow("redirect:/account");
  });
});
