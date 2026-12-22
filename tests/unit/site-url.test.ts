import { describe, expect, it } from "vitest";
import {
  effectiveNextAuthUrl,
  isHttpsDeployment,
  normaliseNextAuthUrlEnv,
  siteOrigin,
} from "@/lib/site-url";

const PREVIEW = {
  VERCEL: "1",
  VERCEL_ENV: "preview",
  VERCEL_BRANCH_URL:
    "khareedo-git-fix-local-env-setup-muhammadadeel0072s-projects.vercel.app",
  VERCEL_URL: "khareedo-abc123-muhammadadeel0072s-projects.vercel.app",
};
const PREVIEW_ORIGIN =
  "https://khareedo-git-fix-local-env-setup-muhammadadeel0072s-projects.vercel.app";

describe("siteOrigin / effectiveNextAuthUrl", () => {
  it("ignores a localhost NEXTAUTH_URL on Vercel Preview and derives the branch origin", () => {
    const env = { ...PREVIEW, NEXTAUTH_URL: "http://localhost:3000" };
    expect(siteOrigin(env)).toBe(PREVIEW_ORIGIN);
    expect(effectiveNextAuthUrl(env)).toBe(PREVIEW_ORIGIN);
    expect(isHttpsDeployment(env)).toBe(true);
  });

  it("ignores 127.0.0.1 NEXTAUTH_URL on Vercel", () => {
    expect(
      siteOrigin({ ...PREVIEW, NEXTAUTH_URL: "http://127.0.0.1:3000" })
    ).toBe(PREVIEW_ORIGIN);
  });

  it("pinned non-localhost NEXTAUTH_URL still wins on Vercel (production domain)", () => {
    const env = {
      VERCEL: "1",
      VERCEL_ENV: "production",
      VERCEL_PROJECT_PRODUCTION_URL: "khareedo-sigma.vercel.app",
      NEXTAUTH_URL: "https://shop.example.pk",
    };
    expect(siteOrigin(env)).toBe("https://shop.example.pk");
    expect(isHttpsDeployment(env)).toBe(true);
  });

  it("local Windows dev unchanged: localhost NEXTAUTH_URL honoured off Vercel", () => {
    const env = { NEXTAUTH_URL: "http://localhost:3000" };
    expect(siteOrigin(env)).toBe("http://localhost:3000");
    expect(isHttpsDeployment(env)).toBe(false);
  });

  it("vercel dev (VERCEL_ENV=development) keeps localhost", () => {
    const env = {
      VERCEL: "1",
      VERCEL_ENV: "development",
      NEXTAUTH_URL: "http://localhost:3000",
    };
    expect(siteOrigin(env)).toBe("http://localhost:3000");
    expect(isHttpsDeployment(env)).toBe(false);
  });

  it("unset NEXTAUTH_URL on Vercel Preview derives branch origin", () => {
    expect(siteOrigin(PREVIEW)).toBe(PREVIEW_ORIGIN);
  });

  it("malformed NEXTAUTH_URL on Vercel falls back to platform origin", () => {
    expect(siteOrigin({ ...PREVIEW, NEXTAUTH_URL: "not a url" })).toBe(
      PREVIEW_ORIGIN
    );
  });
});

describe("normaliseNextAuthUrlEnv", () => {
  it("rewrites localhost NEXTAUTH_URL to the Vercel origin so NextAuth OAuth redirect_uri is correct", () => {
    const env = {
      ...PREVIEW,
      NEXTAUTH_URL: "http://localhost:3000",
    };
    expect(normaliseNextAuthUrlEnv(env)).toBe(PREVIEW_ORIGIN);
    expect(env.NEXTAUTH_URL).toBe(PREVIEW_ORIGIN);
    expect(`${env.NEXTAUTH_URL}/api/auth/callback/google`).toBe(
      `${PREVIEW_ORIGIN}/api/auth/callback/google`
    );
  });

  it("removes localhost pin on Vercel when no platform origin is available", () => {
    const env = {
      VERCEL: "1",
      VERCEL_ENV: "preview",
      NEXTAUTH_URL: "http://localhost:3000",
    };
    normaliseNextAuthUrlEnv(env);
    expect(env.NEXTAUTH_URL).toBeUndefined();
  });

  it("does not touch pinned production origin or local dev", () => {
    const prod = {
      VERCEL: "1",
      VERCEL_ENV: "production",
      NEXTAUTH_URL: "https://shop.example.pk",
    };
    normaliseNextAuthUrlEnv(prod);
    expect(prod.NEXTAUTH_URL).toBe("https://shop.example.pk");

    const local = {
      NEXTAUTH_URL: "http://localhost:3000",
    };
    normaliseNextAuthUrlEnv(local);
    expect(local.NEXTAUTH_URL).toBe("http://localhost:3000");
  });
});
