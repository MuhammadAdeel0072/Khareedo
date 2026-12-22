// Read-only Prisma commands for the PostgreSQL schema.
//
// Usage (through npm):
//   npm run db:postgres:validate
//   npm run db:postgres:status
//
// prisma/schema.postgres.prisma reads env("DATABASE_URL"), but in this repo
// DATABASE_URL is the local SQLite URL and the application database is
// SUPABASE_POSTGRES_URL. This wrapper does that mapping for the child process
// only. The schema deliberately does NOT read SUPABASE_POSTGRES_URL itself:
// Prisma auto-loads .env, so a bare `prisma db push` or `migrate reset` with
// that schema would then target the live Supabase database.
//
// Only commands that cannot change a database are accepted. Schema changes go
// through `npm run db:postgres:deploy` (see docs/SQL-SAFETY.md).
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const COMMANDS = {
  validate: ["validate"],
  status: ["migrate", "status"],
};
const LOOPBACK_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

function fail(message) {
  console.error(`prisma-postgres: refused: ${message}`);
  process.exit(1);
}

const [command, ...rest] = process.argv.slice(2);
if (!command || !Object.hasOwn(COMMANDS, command) || rest.length > 0) {
  fail("usage: node scripts/prisma-postgres.mjs <validate|status>");
}

function statusUrl() {
  let url;
  try {
    url = new URL(process.env.SUPABASE_POSTGRES_URL ?? "");
  } catch {
    fail("SUPABASE_POSTGRES_URL is not set to a valid URL.");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    fail("SUPABASE_POSTGRES_URL must be a PostgreSQL URL.");
  }
  // Same TLS policy as src/lib/db.ts: loopback has no TLS, everything else
  // is verified against the configured CA.
  if (LOOPBACK_HOSTS.includes(url.hostname)) {
    url.searchParams.set("sslmode", "disable");
  } else {
    const caPath = process.env.SUPABASE_DB_CA_CERT;
    if (!caPath) fail("SUPABASE_DB_CA_CERT is required for a remote database.");
    readFileSync(resolve(caPath));
    url.searchParams.set("sslmode", "verify-full");
    url.searchParams.set("sslrootcert", resolve(caPath));
  }
  return url.toString();
}

// `validate` never connects, so it needs no real credentials.
const databaseUrl =
  command === "validate" ? "postgresql://validate:validate@127.0.0.1:5432/validate" : statusUrl();

const result = spawnSync(
  process.execPath,
  [
    "node_modules/prisma/build/index.js",
    ...COMMANDS[command],
    "--schema",
    "prisma/schema.postgres.prisma",
  ],
  { stdio: "inherit", env: { ...process.env, DATABASE_URL: databaseUrl }, windowsHide: true },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
