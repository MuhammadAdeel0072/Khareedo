// Subprocess tests for scripts/prisma-postgres.mjs. No test opens a database.
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
const wrapper = join(repoRoot, "scripts", "prisma-postgres.mjs");

function run(args: string[], env: Record<string, string> = {}) {
  return spawnSync(process.execPath, [wrapper, ...args], {
    cwd: repoRoot,
    env: { PATH: process.env.PATH ?? "", NODE_ENV: "test", ...env },
    encoding: "utf8",
  });
}

describe("prisma-postgres wrapper", () => {
  it.each([
    [[]],
    [["reset"]],
    [["push"]],
    [["deploy"]],
    [["migrate", "reset"]],
    [["status", "--schema", "other.prisma"]],
  ])("refuses %j", (args) => {
    const result = run(args);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("prisma-postgres: refused");
  });

  it("validates the PostgreSQL schema while DATABASE_URL stays the SQLite URL", () => {
    const result = run(["validate"], { DATABASE_URL: "file:../db/custom.db" });
    expect(result.stderr).not.toContain("refused");
    expect(result.status).toBe(0);
  }, 60_000);

  it("status refuses a non-PostgreSQL target", () => {
    const result = run(["status"], { SUPABASE_POSTGRES_URL: "file:./dev.db" });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("must be a PostgreSQL URL");
  });

  it("status refuses a remote database without the CA and never prints the URL", () => {
    const result = run(["status"], {
      SUPABASE_POSTGRES_URL: "postgresql://postgres:s3cret@db.example.supabase.co:5432/postgres",
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("SUPABASE_DB_CA_CERT is required");
    expect(result.stdout + result.stderr).not.toContain("s3cret");
  });
});
