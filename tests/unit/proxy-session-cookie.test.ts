// The proxy must read the same session cookie that sign-in writes. On Vercel it
// runs as a separate function that never loads src/lib/auth.ts, so it cannot
// rely on that module correcting NEXTAUTH_URL. When the two disagreed, /admin
// sent a signed-in administrator to /admin/login, which sent them back, forever.
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { encode } from "next-auth/jwt";
import { proxy } from "@/proxy";

const SECRET = "unit-test-secret-long-enough-for-a-jwt";
const SECURE = "__Secure-next-auth.session-token";
const PLAIN = "next-auth.session-token";

async function visit(path: string, cookie: string, env: Record<string, string>) {
  for (const key of ["NEXTAUTH_URL", "VERCEL", "VERCEL_ENV", "VERCEL_URL", "VERCEL_BRANCH_URL"]) vi.stubEnv(key, undefined);
  vi.stubEnv("NEXTAUTH_SECRET", SECRET);
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  const token = await encode({ token: { sub: "u1", role: "ADMIN" }, secret: SECRET });
  return proxy(new NextRequest(`https://shop.example${path}`, { headers: { cookie: `${cookie}=${token}` } }));
}

afterEach(() => vi.unstubAllEnvs());

describe("proxy session cookie", () => {
  const vercel = { VERCEL: "1", VERCEL_ENV: "preview", VERCEL_BRANCH_URL: "shop.example" };
  it.each([
    ["Vercel with a localhost NEXTAUTH_URL", { ...vercel, NEXTAUTH_URL: "http://localhost:3000" }, SECURE],
    ["Vercel without NEXTAUTH_URL", vercel, SECURE],
    ["an https NEXTAUTH_URL", { NEXTAUTH_URL: "https://shop.example" }, SECURE],
    ["local http", { NEXTAUTH_URL: "http://localhost:3000" }, PLAIN],
  ])("accepts a signed-in session: %s", async (_name, env, cookie) => {
    for (const path of ["/admin", "/account"]) {
      expect((await visit(path, cookie, env)).headers.get("location")).toBeNull();
    }
  });

  it("does not accept the insecure cookie on an https deployment", async () => {
    const res = await visit("/account/orders?page=2", PLAIN, vercel);
    expect(res.headers.get("location")).toBe("https://shop.example/login?callbackUrl=%2Faccount%2Forders%3Fpage%3D2");
  });
});
