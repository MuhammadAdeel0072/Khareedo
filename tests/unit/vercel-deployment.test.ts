// Vercel deployment blockers: platform trusted-proxy, CA PEM env, cron auth.
import { afterEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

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

// Self-signed throwaway CA; its private key was discarded.
const TEST_CA_PEM = `-----BEGIN CERTIFICATE-----
MIIBjDCCATOgAwIBAgIUHTBIZrUHEUCS3hrJi0uNhmN2MiIwCgYIKoZIzj0EAwIw
GzEZMBcGA1UEAwwQS2hhcmVlZG8gVGVzdCBDQTAgFw0yNjEyMTkxNjEzNThaGA8y
MTI2MTEyNTE2MTM1OFowGzEZMBcGA1UEAwwQS2hhcmVlZG8gVGVzdCBDQTBZMBMG
ByqGSM49AgEGCCqGSM49AwEHA0IABL5kJs+bo5gatTcg4/gpF5ujAsc2a5dm5of6
80NfsVx7/A47XaizCd355CUncipE4EbnR7USLRN5l+sDfZ4RY0ejUzBRMB0GA1Ud
DgQWBBQ7IntdZ4PDstYB5OZSTQgRWJCVyTAfBgNVHSMEGDAWgBQ7IntdZ4PDstYB
5OZSTQgRWJCVyTAPBgNVHRMBAf8EBTADAQH/MAoGCCqGSM49BAMCA0cAMEQCIEEo
PJ01EwrmRBaORtSFDFt7zAjWtS9/nfv1w8RqQgyaAiA9TVXMdQYaNaL/rqyF9PZU
pUctQ16ovG101YOdGhM8Ag==
-----END CERTIFICATE-----`;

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
  const pem = TEST_CA_PEM;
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
    // One instance serves several requests at once; with a single connection they
    // queued past pool_timeout and pages failed.
    expect(url.searchParams.get("connection_limit")).toBe("5");
    expect(url.searchParams.get("pgbouncer")).toBe("true");
  });
});

describe("database CA per environment", () => {
  const WINDOWS_CA = "D:\\Khareedo\\certs\\prod-ca-2021.crt";
  const POOLER =
    "postgresql://postgres.ref:secret@aws-1-eu-central-1.pooler.supabase.com:6543/postgres";
  // The module opens a client on import, so load it against a loopback URL
  // and only then apply the environment under test.
  async function loadUrlBuilder(env: Record<string, string>) {
    vi.resetModules();
    delete (globalThis as { prisma?: unknown }).prisma;
    for (const k of KEYS) delete process.env[k];
    process.env.SUPABASE_POSTGRES_URL = "postgresql://postgres:secret@localhost:5432/postgres";
    const { postgresConnectionUrl } = await import("@/lib/db");
    Object.assign(process.env, { SUPABASE_POSTGRES_URL: POOLER }, env);
    return () => new URL(postgresConnectionUrl()).searchParams;
  }

  for (const platform of [{ VERCEL: "1" }, { VERCEL_ENV: "preview" }, { VERCEL_ENV: "production" }] as Record<string, string>[]) {
    const name = Object.entries(platform).flat().join("=");
    it(`Vercel (${name}): never reads the file path, and names the missing variable`, async () => {
      const build = await loadUrlBuilder({ ...platform, SUPABASE_DB_CA_CERT: WINDOWS_CA });
      expect(build).toThrow(/SUPABASE_DB_CA_CERT_PEM is required on Vercel/);
      expect(build).not.toThrow(/ENOENT/);
    });
  }

  it("Vercel: uses the PEM in a temp file even when a Windows path is also set", async () => {
    const params = (await loadUrlBuilder({
      VERCEL: "1", SUPABASE_DB_CA_CERT: WINDOWS_CA, SUPABASE_DB_CA_CERT_PEM: TEST_CA_PEM,
    }))();
    const caPath = params.get("sslrootcert")!;
    expect(params.get("sslmode")).toBe("verify-full");
    expect(caPath.startsWith(tmpdir())).toBe(true);
    expect(caPath).not.toContain("prod-ca-2021");
    expect(readFileSync(caPath, "utf8").trim()).toBe(TEST_CA_PEM);
  });

  it("Vercel: ignores the file path for a non-Supabase remote host too", async () => {
    const params = (await loadUrlBuilder({
      VERCEL: "1", SUPABASE_DB_CA_CERT: WINDOWS_CA,
      SUPABASE_POSTGRES_URL: "postgresql://postgres:secret@db.example.com:5432/postgres",
    }))();
    expect(params.get("sslmode")).toBe("verify-full");
    expect(params.has("sslrootcert")).toBe(false);
  });

  for (const env of [{}, { VERCEL: "1", VERCEL_ENV: "development" }] as Record<string, string>[]) {
    it(`local machine${env.VERCEL ? " after `vercel env pull`" : ""}: uses the certificate file path`, async () => {
      const dir = mkdtempSync(join(tmpdir(), "khareedo-local-ca-"));
      try {
        const file = join(dir, "prod-ca-2021.crt");
        writeFileSync(file, TEST_CA_PEM);
        const params = (await loadUrlBuilder({ ...env, SUPABASE_DB_CA_CERT: file }))();
        expect(params.get("sslmode")).toBe("verify-full");
        expect(params.get("sslrootcert")).toBe(file);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  }

  it("local machine: a wrong path still fails instead of weakening TLS", async () => {
    const build = await loadUrlBuilder({ SUPABASE_DB_CA_CERT: join(tmpdir(), "khareedo-missing", "ca.crt") });
    expect(build).toThrow(/ENOENT/);
  });

  it("rejects a PEM that is well-formed text but not a real certificate", async () => {
    const fake = `-----BEGIN CERTIFICATE-----\n${Buffer.alloc(300, 7).toString("base64")}\n-----END CERTIFICATE-----`;
    const build = await loadUrlBuilder({ VERCEL: "1", SUPABASE_DB_CA_CERT_PEM: fake });
    expect(build).toThrow(/SUPABASE_DB_CA_CERT_PEM/);
  });

  it("writes the PEM to a private, unpredictable directory once per process", async () => {
    const build = await loadUrlBuilder({ VERCEL: "1", SUPABASE_DB_CA_CERT_PEM: TEST_CA_PEM });
    const first = build().get("sslrootcert")!;
    expect(build().get("sslrootcert")).toBe(first);
    expect(dirname(first)).not.toBe(tmpdir());
    if (process.platform !== "win32") {
      expect(statSync(first).mode & 0o777).toBe(0o600);
      expect(statSync(dirname(first)).mode & 0o777).toBe(0o700);
    }
  });
});

describe("local secrets stay out of deployments", () => {
  const lines = (file: string) =>
    (existsSync(file) ? readFileSync(file, "utf8") : "").split(/\r?\n/).map((l) => l.trim());

  // The Vercel CLI does not read .gitignore, and its built-in ignore list
  // omits `.env`, so .vercelignore has to repeat these.
  it.each([".env*", "*.crt", "*.pem", "*.key", "/certs", "/backups"])(".vercelignore excludes %s", (rule) => {
    expect(lines(".vercelignore")).toContain(rule);
  });
  it("no ignore file re-includes env files or certificates", () => {
    expect(lines(".vercelignore").filter((l) => l.startsWith("!"))).toEqual([]);
    expect(lines(".gitignore").filter((l) => l.startsWith("!") && /env|crt|pem|certs/.test(l)))
      .toEqual(["!.env.example"]);
  });
  it.each([".env*", "*.crt", "*.pem", "*.key", "/certs/"])(".gitignore excludes %s", (rule) => {
    expect(lines(".gitignore")).toContain(rule);
  });
  it("the build generates BOTH Prisma clients before type-checking", () => {
    // Fresh Git clones (Vercel) have no generated/ directory: next build
    // type-checks src/lib/seed.ts + tests, which import the SQLite client
    // types, so generating only the PostgreSQL client fails TS2307.
    const pkg = JSON.parse(readFileSync("package.json", "utf8"));
    expect(pkg.scripts.build).toContain("npm run db:generate &&");
    expect(pkg.scripts.build).toContain("npm run db:generate:postgres &&");
    expect(pkg.scripts.build.indexOf("db:generate")).toBeLessThan(
      pkg.scripts.build.indexOf("next build")
    );
  });
  it.each(["/.vercel", "/node_modules", "/.next", "*.db", "*.dump"])(
    ".vercelignore excludes %s",
    (rule) => {
      expect(lines(".vercelignore")).toContain(rule);
    }
  );
  it("the build does not trace env files or certificates into server output", async () => {
    const { default: config } = await import("../../next.config");
    const excluded = config.outputFileTracingExcludes?.["/*"] ?? [];
    expect(excluded).toEqual(expect.arrayContaining(["./.env*", "./certs/**"]));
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
