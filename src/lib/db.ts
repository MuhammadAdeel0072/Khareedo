import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { X509Certificate } from "node:crypto";
import { PrismaClient as PostgresPrismaClient } from "../../generated/postgres-client";
import {
  getPerformanceContext,
  isDebugLoggingEnabled,
} from "@/lib/performance-timing";
import { isVercelPlatform } from "@/lib/trusted-proxy";

type PrismaClient = ReturnType<typeof createPrismaClient>;

const SUPABASE_POOLER_CONNECTION_LIMIT = 3;
// Per Vercel function instance. One instance serves several requests at once
// and one page runs 5-8 queries, so a single connection made them queue past
// pool_timeout: pages took 7-20 s or failed. Measured with 90 ms database
// latency and 12 parallel requests: limit 1 = 7.0 s median, 5 = 1.9 s.
const VERCEL_POOLER_CONNECTION_LIMIT = 5;
// Prisma's default pool_timeout in seconds — set explicitly rather than
// relying on the default, so the wait-for-a-connection behaviour is visible
// and tunable in one place. Kept at the default value: a saturated pool
// fails fast with a clear timeout instead of queueing indefinitely.
const SUPABASE_POOLER_POOL_TIMEOUT_SECONDS = 10;
// Server-side statement timeout in milliseconds (Stage 2 audit). Without
// it, one hung query can hold one of the 3 pool connections indefinitely
// (a pg_sleep-style stall, a pathological plan, a lock wait) while the
// pool_timeout above only bounds WAITING for a connection, never the
// query itself. 30s: the checkout transaction budget is 15s and the pool
// wait is 10s, so any single statement past 30s is pathological, while
// legitimate slow reads (admin exports, dashboard aggregates) keep ample
// headroom. Enforced by the server (error 57014, connection stays
// usable), not by dropping the connection client-side.
const STATEMENT_TIMEOUT_MS = 30_000;
const SLOW_DATABASE_OPERATION_THRESHOLD_MS = 1_000;

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

// One temp file per PEM value and process (postgresConnectionUrl can run more
// than once).
const materialisedCaPaths = new Map<string, string>();

/**
 * True on Vercel's own build and function machines. `vercel env pull` and
 * `vercel dev` set VERCEL_ENV=development on a developer's computer, where the
 * local certificate file does exist.
 */
function isVercelHosted(): boolean {
  return isVercelPlatform() && process.env.VERCEL_ENV !== "development";
}

/**
 * Trim whitespace/newlines and strip ONE pair of surrounding single/double
 * quotes from an env value. Dashboard env entry (Vercel included) takes the
 * value literally, so a value pasted from a .env file as "postgresql://…"
 * keeps its quotes and fails URL parsing with an opaque "Invalid URL".
 * Only a matched outer pair is removed; inner content is untouched.
 */
function normaliseEnvValue(raw: string): string {
  const trimmed = raw.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/**
 * Normalise + validate PEM content from an env var and write it to a private
 * temp file for Prisma's sslrootcert path. Accepts real newlines or escaped
 * \n sequences (single-line env entry). Throws on anything that is not a
 * PEM certificate — verification is never weakened to make a bad value work.
 */
export function materialiseCaPem(rawInput: string): string {
  const raw = normaliseEnvValue(rawInput);
  const pem = raw.includes("\\n") ? raw.replace(/\\n/g, "\n") : raw;
  const trimmed = pem.trim();
  if (
    !trimmed.startsWith("-----BEGIN CERTIFICATE-----") ||
    !trimmed.endsWith("-----END CERTIFICATE-----")
  ) {
    throw new Error(
      "SUPABASE_DB_CA_CERT_PEM is not a PEM certificate (expected -----BEGIN CERTIFICATE----- … -----END CERTIFICATE-----). " +
        "Paste the full Supabase CA certificate content; do not disable TLS verification."
    );
  }
  const body = trimmed
    .replace("-----BEGIN CERTIFICATE-----", "")
    .replace("-----END CERTIFICATE-----", "")
    .replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/=]+$/.test(body) || body.length < 100) {
    throw new Error("SUPABASE_DB_CA_CERT_PEM certificate body is not valid base64 PEM content.");
  }
  try {
    new X509Certificate(trimmed);
  } catch {
    // A truncated or altered paste would otherwise surface much later as an
    // opaque TLS error from the database engine.
    throw new Error("SUPABASE_DB_CA_CERT_PEM could not be parsed as an X.509 certificate. Paste it again in full.");
  }
  const existing = materialisedCaPaths.get(trimmed);
  if (existing && existsSync(existing)) return existing;
  // mkdtemp gives a fresh 0700 directory, so nobody else can pre-create or
  // replace the trust anchor, and parallel build workers never share a file.
  const caPath = join(mkdtempSync(join(tmpdir(), "khareedo-supabase-ca-")), "ca.pem");
  writeFileSync(caPath, `${trimmed}\n`, { mode: 0o600, flag: "wx" });
  materialisedCaPaths.set(trimmed, caPath);
  return caPath;
}

export function postgresConnectionUrl(): string {
  const rawConnectionString = process.env.SUPABASE_POSTGRES_URL;
  const connectionString = rawConnectionString
    ? normaliseEnvValue(rawConnectionString)
    : "";
  if (!connectionString) {
    throw new Error("SUPABASE_POSTGRES_URL is required for the application database.");
  }

  // Fail fast with an actionable message that names the variable and the
  // expected format — never echo the value (it contains the DB password).
  // A raw `new URL()` TypeError ("Invalid URL") at build/page-data time
  // gives no hint which env var is malformed.
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error(
      "SUPABASE_POSTGRES_URL is not a valid PostgreSQL connection URL. " +
        "Expected format: postgresql://USER:PASSWORD@HOST:PORT/DATABASE " +
        "(copy it from Supabase Dashboard → Connect, paste the value without " +
        "surrounding quotes or line breaks, and URL-encode special characters " +
        "in the password). The configured value is not shown for security."
    );
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error(
      "SUPABASE_POSTGRES_URL must be a PostgreSQL connection URL " +
        "(postgresql://USER:PASSWORD@HOST:PORT/DATABASE)."
    );
  }

  // Loopback databases (local dev / preview / CI) have no TLS layer; anything
  // else — including every real Supabase host — keeps strict verify-full TLS.
  const isLoopbackDb = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname);
  url.searchParams.set("sslmode", isLoopbackDb ? "disable" : "verify-full");
  // Pool sizing for Supabase pooler hosts (R3). Supabase runs two pooler
  // modes: session mode on :5432 (the URL .env.example documents — the mode
  // this project uses) and transaction mode on :6543. The old condition
  // only matched port 5432, so a :6543 URL silently got no limit at all and
  // Prisma's default pool (2 x CPUs + 1 connections) applied — the exact
  // thing the limit exists to prevent on a shared PgBouncer. The limit now
  // applies to ANY pooler host regardless of port (an empty port also means
  // 5432, the PostgreSQL default). Direct *.supabase.co hosts are
  // untouched: a direct connection has no PgBouncer in front, so Prisma's
  // default pool is the right size there. An explicit connection_limit /
  // pool_timeout in the URL always wins over these defaults. The limit
  // stays at 3 (conservative — one long-running server process; PgBouncer
  // session mode holds a server connection per client connection, so a
  // small pool avoids exhausting the pooler's per-user budget).
  if (url.hostname.endsWith(".pooler.supabase.com")) {
    if (!url.searchParams.has("connection_limit")) {
      // Serverless (Vercel): every function instance holds its own pool, so
      // keep it small and rely on the Supabase transaction pooler (port
      // 6543) to share server connections. Persistent runtimes keep 3.
      // An explicit connection_limit in the URL always wins.
      const onVercel = process.env.VERCEL === "1" || Boolean(process.env.VERCEL_ENV);
      url.searchParams.set(
        "connection_limit",
        String(onVercel ? VERCEL_POOLER_CONNECTION_LIMIT : SUPABASE_POOLER_CONNECTION_LIMIT)
      );
    }
    // Transaction-mode pooler (6543) requires Prisma's pgbouncer mode
    // (disables prepared statements PgBouncer transaction pooling cannot
    // keep). Added only for :6543 and only when absent.
    if (url.port === "6543" && !url.searchParams.has("pgbouncer")) {
      url.searchParams.set("pgbouncer", "true");
    }
    if (!url.searchParams.has("pool_timeout")) {
      url.searchParams.set(
        "pool_timeout",
        String(SUPABASE_POOLER_POOL_TIMEOUT_SECONDS)
      );
    }
  }

  // Statement timeout (R4): libpq's `options` startup parameter carries
  // `-c statement_timeout=…` to the server, and Prisma 6's query engine
  // (quaint, tokio-postgres) forwards `options` verbatim — verified
  // against disposable Postgres 16.4: SHOW statement_timeout returns
  // 30s and SELECT pg_sleep(35) is cancelled by the server at ~30s with
  // the connection left usable (see audit-stage2-fixes.md). An explicit
  // `options` in the URL always wins. Applies to the app runtime pool
  // only: `prisma migrate deploy` builds its DATABASE_URL from the raw
  // env value (scripts/deploy-postgres-migrations.mjs), never through
  // this function, so migrations keep no statement timeout. STAGING
  // CHECK (unverifiable from this sandbox): confirm SHOW
  // statement_timeout returns 30s on a Supabase connection — if the
  // Supavisor pooler strips the `options` startup parameter, the
  // fallback is a one-time `ALTER ROLE <app role> SET statement_timeout`
  // in the Supabase SQL editor, not a code change.
  if (!url.searchParams.has("options")) {
    url.searchParams.set(
      "options",
      `-c statement_timeout=${STATEMENT_TIMEOUT_MS}`,
    );
  }

  // Supabase Postgres (pooler and direct hosts) presents a certificate signed
  // by Supabase's private CA (Supabase Root 2021 CA), which is not in the
  // runtime's trusted roots. Without the downloaded CA certificate, verify-full
  // TLS fails with a cryptic certificate error, so fail fast with an actionable
  // message instead. Loopback databases are unaffected (sslmode=disable).
  const isSupabaseHost =
    url.hostname.endsWith(".pooler.supabase.com") ||
    url.hostname.endsWith(".supabase.co");
  // CA source, in precedence order:
  // 1. SUPABASE_DB_CA_CERT_PEM — PEM content in an env var (Vercel/serverless,
  //    where no local cert file exists). Prisma's engine takes sslrootcert as
  //    a FILE path, so the validated PEM is materialised to a private temp
  //    file (0600) and that path is used. TLS stays verify-full.
  // 2. SUPABASE_DB_CA_CERT — local file path (Windows/VPS). Ignored on Vercel:
  //    a path from another machine can never exist there, and resolve() on
  //    Linux turns "D:\\..." into "<cwd>/D:\\...", a misleading ENOENT.
  const caPemRaw = process.env.SUPABASE_DB_CA_CERT_PEM
    ? normaliseEnvValue(process.env.SUPABASE_DB_CA_CERT_PEM)
    : undefined;
  const onVercel = isVercelHosted();
  const caCertificate =
    onVercel || !process.env.SUPABASE_DB_CA_CERT
      ? undefined
      : normaliseEnvValue(process.env.SUPABASE_DB_CA_CERT) || undefined;
  if (isSupabaseHost && !caPemRaw && !caCertificate) {
    if (onVercel) {
      throw new Error(
        "SUPABASE_DB_CA_CERT_PEM is required on Vercel when connecting to a Supabase host. " +
          "Add it to the Vercel project's environment variables with the CA certificate content. " +
          "SUPABASE_DB_CA_CERT is a file path on another machine and is ignored on Vercel."
      );
    }
    throw new Error(
      "SUPABASE_DB_CA_CERT_PEM (or SUPABASE_DB_CA_CERT) is required when connecting to a Supabase host. " +
        "Supabase Postgres presents a certificate signed by Supabase's private CA, " +
        "which is not in the runtime's trusted roots, so verify-full TLS fails without it. " +
        "Download the CA certificate from Supabase Dashboard → Database Settings → SSL Configuration; " +
        "on Vercel paste its PEM content into SUPABASE_DB_CA_CERT_PEM, locally set SUPABASE_DB_CA_CERT to its file path."
    );
  }
  if (caPemRaw) {
    url.searchParams.set("sslrootcert", materialiseCaPem(caPemRaw));
  } else if (caCertificate) {
    const caPath = resolve(caCertificate);
    readFileSync(caPath);
    url.searchParams.set("sslrootcert", caPath);
  }

  return url.toString();
}

function createPrismaClient() {
  const client = new PostgresPrismaClient({
    datasources: { db: { url: postgresConnectionUrl() } },
    log: ["error"],
  });

  return client.$extends({
    query: {
      async $allOperations({ model, operation, args, query }) {
        if (
          operation === "$queryRaw" ||
          operation === "$queryRawUnsafe" ||
          operation === "$executeRaw" ||
          operation === "$executeRawUnsafe"
        ) {
          return query(args);
        }
        const context = getPerformanceContext();
        if (!context && !isDebugLoggingEnabled) return query(args);

        const startedAt = performance.now();
        try {
          return await query(args);
        } finally {
          const durationMs = Math.round(performance.now() - startedAt);
          if (durationMs >= SLOW_DATABASE_OPERATION_THRESHOLD_MS) {
            console.warn(
              `[performance:slow] database=${model ?? "raw"}.${operation} durationMs=${durationMs}`
            );
          }
        }
      },
    },
  });
}

export const db = globalForPrisma.prisma ?? createPrismaClient();

// Cache the client on globalThis in EVERY environment: the standalone prod
// server can evaluate this module more than once (per server bundle), and a
// fresh PrismaClient per evaluation would open its own pool — connection
// storms and serialized queries under load. Harmless in dev, protective in prod.
globalForPrisma.prisma = db;
