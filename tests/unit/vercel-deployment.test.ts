// Vercel deployment blockers: platform trusted-proxy, CA PEM env, cron auth.
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

vi.mock("../../generated/postgres-client", () => ({
  PrismaClient: class {
    constructor(_options: unknown) {}
    $extends(_extension: unknown) { return this; }
  },
}));
const mockDeliver = vi.hoisted(() => vi.fn(async () => ({
  considered: 1, delivered: 1, discarded: 0, failed: 0, permanentlyFailed: 0,
})));
vi.mock("@/services/email-outbox.service", () => ({
  deliverPendingOutboxEmails: mockDeliver,
}));

import { clientIp } from "@/lib/rate-limit";
import { isVercelPlatform, requireTrustedProxyInProduction } from "@/lib/trusted-proxy";
import { isAuthorizedCronRequest } from "@/lib/cron-auth";
import { requestOrigin } from "@/lib/request-origin";

const KEYS = ["VERCEL","VERCEL_ENV","TRUSTED_PROXY_IPS","NODE_ENV","NEXT_PHASE",
  "KHAREEDO_ALLOW_UNSET_TRUSTED_PROXY_IPS","CRON_SECRET","SUPABASE_POSTGRES_URL",
  "SUPABASE_DB_CA_CERT","SUPABASE_DB_CA_CERT_PEM"] as const;
afterEach(() => { for (const k of KEYS) delete process.env[k]; vi.unstubAllEnvs(); vi.clearAllMocks(); });

describe("Vercel trusted proxy", () => {
  it("detects Vercel platform env", () => {
    expect(isVercelPlatform()).toBe(false);
    process.env.VERCEL = "1"; expect(isVercelPlatform()).toBe(true);
    delete process.env.VERCEL; process.env.VERCEL_ENV = "preview";
    expect(isVercelPlatform()).toBe(true);
  });
  it("clientIp uses platform headers on Vercel without TRUSTED_PROXY_IPS", () => {
    process.env.VERCEL = "1";
    const h = new Headers({ "x-vercel-forwarded-for": "203.0.113.7", "x-forwarded-for": "198.51.100.9" });
    expect(clientIp(h)).toBe("203.0.113.7");
    expect(clientIp(new Headers({ "x-real-ip": "203.0.113.8" }))).toBe("203.0.113.8");
  });
  it("rejects malformed/multi-value platform IP instead of minting a bucket", () => {
    process.env.VERCEL = "1";
    expect(clientIp(new Headers({ "x-real-ip": "not-an-ip" }))).toBe("unknown");
    expect(clientIp(new Headers({ "x-vercel-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toBe("203.0.113.7");
  });
  it("non-Vercel without trusted proxy still ignores forwarded headers", () => {
    expect(clientIp(new Headers({ "x-real-ip": "203.0.113.7" }))).toBe("unknown");
  });
  it("boot guard passes on Vercel, still throws off Vercel in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => requireTrustedProxyInProduction()).toThrow(/TRUSTED_PROXY_IPS/);
    process.env.VERCEL = "1";
    expect(() => requireTrustedProxyInProduction()).not.toThrow();
  });
  it("requestOrigin trusts forwarded host/proto on Vercel", () => {
    process.env.VERCEL = "1";
    const h = new Headers({ host: "internal", "x-forwarded-host": "khareedo.example", "x-forwarded-proto": "https" });
    expect(requestOrigin(h)).toBe("https://khareedo.example");
  });
});

describe("Supabase CA PEM env", () => {
  const body = Buffer.alloc(300, 7).toString("base64");
  const pem = `-----BEGIN CERTIFICATE-----\n${body}\n-----END CERTIFICATE-----`;
  it("materialises escaped-newline PEM to a private file", async () => {
    process.env.SUPABASE_POSTGRES_URL = "postgresql://postgres:secret@localhost:5432/postgres";
    const { materialiseCaPem } = await import("@/lib/db");
    const path = materialiseCaPem(pem.replace(/\n/g, "\\n"));
    expect(readFileSync(path, "utf8")).toContain("BEGIN CERTIFICATE");
  });
  it("rejects non-PEM values", async () => {
    process.env.SUPABASE_POSTGRES_URL = "postgresql://postgres:secret@localhost:5432/postgres";
    const { materialiseCaPem } = await import("@/lib/db");
    expect(() => materialiseCaPem("not a cert")).toThrow(/not a PEM/);
  });
  it("PEM takes precedence and pooling is serverless-safe on Vercel", async () => {
    vi.resetModules();
    delete (globalThis as { prisma?: unknown }).prisma;
    process.env.VERCEL = "1";
    process.env.SUPABASE_POSTGRES_URL =
      "postgresql://postgres.ref:secret@aws-1-eu-central-1.pooler.supabase.com:6543/postgres";
    process.env.SUPABASE_DB_CA_CERT_PEM = pem;
    process.env.SUPABASE_DB_CA_CERT = "/nonexistent/path.pem";
    const { postgresConnectionUrl } = await import("@/lib/db");
    const url = new URL(postgresConnectionUrl());
    expect(url.searchParams.get("sslmode")).toBe("verify-full");
    expect(url.searchParams.get("sslrootcert")).toContain("khareedo-supabase-ca-");
    expect(url.searchParams.get("connection_limit")).toBe("1");
    expect(url.searchParams.get("pgbouncer")).toBe("true");
  });
});

describe("cron authorization", () => {
  const req = (auth?: string) => new Request("https://x/api/cron/email-outbox",
    auth ? { headers: { authorization: auth } } : undefined);
  it("fails closed when CRON_SECRET unset or short", () => {
    expect(isAuthorizedCronRequest(req("Bearer anything-long-enough"))).toBe(false);
    process.env.CRON_SECRET = "short";
    expect(isAuthorizedCronRequest(req("Bearer short"))).toBe(false);
  });
  it("accepts only the exact bearer secret", () => {
    process.env.CRON_SECRET = "a-long-random-cron-secret-value";
    expect(isAuthorizedCronRequest(req())).toBe(false);
    expect(isAuthorizedCronRequest(req("Bearer wrong-secret-value-here"))).toBe(false);
    expect(isAuthorizedCronRequest(req("Bearer a-long-random-cron-secret-value"))).toBe(true);
  });
  it("email cron route: 401 without secret, runs one batch with it", async () => {
    process.env.CRON_SECRET = "a-long-random-cron-secret-value";
    const { GET } = await import("@/app/api/cron/email-outbox/route");
    expect((await GET(req())).status).toBe(401);
    expect(mockDeliver).not.toHaveBeenCalled();
    const ok = await GET(req("Bearer a-long-random-cron-secret-value"));
    expect(ok.status).toBe(200);
    expect(mockDeliver).toHaveBeenCalledWith(25);
  });
});
