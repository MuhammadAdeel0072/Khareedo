// scripts/admin-account.mjs: the only supported way to create an administrator
// or set an administrator's password outside the app.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import { assertDisposableTestDatabase } from "../helpers/disposable-sqlite.mjs";

vi.mock("@/lib/db", async () => {
  const { PrismaClient } = await import("../../generated/sqlite-client");
  return { db: new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } }, log: ["error"] }) };
});

import { db } from "@/lib/db";
import {
  applyAdminAccount,
  checkPassword,
  parseArgs,
  planAdminAccount,
  sanitizedErrorDetail,
  supabaseTarget,
} from "../../scripts/admin-account.mjs";

assertDisposableTestDatabase();

const PASSWORD = "correct-horse-battery-9";
const ADMIN = "owner@example.invalid";
const CUSTOMER = "shopper@example.invalid";

beforeAll(async () => {
  await db.user.create({ data: { email: CUSTOMER, name: "Shopper", passwordHash: "unchanged" } });
});
afterAll(() => db.$disconnect());

describe("admin account script", () => {
  it("creates a verified administrator and records it without the password", async () => {
    const { userId } = await applyAdminAccount(db, { email: ADMIN, name: "Owner", create: true, password: PASSWORD });
    const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user).toMatchObject({ email: ADMIN, role: "ADMIN" });
    expect(user.emailVerified).not.toBeNull();
    expect(await bcrypt.compare(PASSWORD, user.passwordHash!)).toBe(true);
    const audit = await db.adminAuditLog.findMany({ where: { targetId: userId } });
    expect(audit.map((row) => row.action)).toEqual(["admin.account.created"]);
    expect(JSON.stringify(audit)).not.toContain(PASSWORD);
  });

  it("resets an administrator's password, ends sessions and drops reset links", async () => {
    const before = await db.user.findUniqueOrThrow({ where: { email: ADMIN } });
    await db.passwordResetToken.create({
      data: { tokenHash: "h1", userId: before.id, email: ADMIN, expiresAt: new Date(Date.now() + 60_000) },
    });
    const next = "another-long-secret-77";
    await applyAdminAccount(db, { email: ADMIN, name: "", create: false, password: next });
    const after = await db.user.findUniqueOrThrow({ where: { email: ADMIN } });
    expect(await bcrypt.compare(next, after.passwordHash!)).toBe(true);
    expect(after.passwordChangedAt!.getTime()).toBeGreaterThan(before.passwordChangedAt!.getTime());
    expect(after.name).toBe("Owner");
    expect(await db.passwordResetToken.count({ where: { userId: before.id } })).toBe(0);
  });

  it("never touches or promotes a customer, and never creates over an account", async () => {
    await expect(applyAdminAccount(db, { email: CUSTOMER, name: "", create: false, password: PASSWORD })).rejects.toThrow("not an administrator");
    await expect(applyAdminAccount(db, { email: CUSTOMER, name: "X Y", create: true, password: PASSWORD })).rejects.toThrow("already exists");
    await expect(planAdminAccount(db, { email: "nobody@example.invalid", create: false })).rejects.toThrow("No account");
    expect(await db.user.findUniqueOrThrow({ where: { email: CUSTOMER } })).toMatchObject({ role: "CUSTOMER", passwordHash: "unchanged" });
  });

  it("rejects weak, published and over-long passwords", () => {
    for (const bad of ["", "short", "Khareedo-2026-admin", "a".repeat(73), "é".repeat(40)]) {
      expect(() => checkPassword(bad)).toThrow();
    }
    expect(() => checkPassword(PASSWORD)).not.toThrow();
  });

  it("does not accept a password argument or echo it", () => {
    let message = "";
    try {
      parseArgs(["--email", ADMIN, "--password=hunter2-hunter2"]);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("Unknown argument");
    expect(message).not.toContain("hunter2");
  });

  it("only targets the configured Supabase project and never leaks the URL", () => {
    const env = {
      NEXT_PUBLIC_SUPABASE_URL: "https://abcd.supabase.co",
      SUPABASE_DB_CA_CERT: "ca.crt",
      SUPABASE_POSTGRES_URL: "postgresql://postgres.abcd:s3cret@aws-0.pooler.supabase.com:5432/postgres",
    };
    expect(supabaseTarget(env).projectRef).toBe("abcd");
    for (const url of [
      undefined,
      "file:./db.sqlite",
      "postgresql://postgres:s3cret@127.0.0.1:5432/postgres",
      "postgresql://postgres.other:s3cret@aws-0.pooler.supabase.com:5432/postgres",
      "postgresql://postgres.abcd:s3cret@evil.example.com:5432/postgres",
    ]) {
      let message = "";
      try {
        supabaseTarget({ ...env, SUPABASE_POSTGRES_URL: url });
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).not.toBe("");
      expect(message).not.toContain("s3cret");
    }
  });
  it("sets pgbouncer=true only for the transaction pooler (:6543)", () => {
    const base = { NEXT_PUBLIC_SUPABASE_URL: "https://abcd.supabase.co", SUPABASE_DB_CA_CERT: "ca.crt" };
    const tx = supabaseTarget({ ...base, SUPABASE_POSTGRES_URL: "postgresql://postgres.abcd:s3cret@aws-1-eu-central-1.pooler.supabase.com:6543/postgres" });
    const txUrl = new URL(tx.url);
    expect(txUrl.searchParams.get("pgbouncer")).toBe("true");
    expect(txUrl.searchParams.get("connection_limit")).toBe("1");
    expect(txUrl.searchParams.get("sslmode")).toBe("verify-full");
    const session = supabaseTarget({ ...base, SUPABASE_POSTGRES_URL: "postgresql://postgres.abcd:s3cret@aws-1-eu-central-1.pooler.supabase.com:5432/postgres" });
    expect(new URL(session.url).searchParams.has("pgbouncer")).toBe(false);
  });

  it("sanitizes error detail so no URL or password is printed", () => {
    const detail = sanitizedErrorDetail(Object.assign(
      new Error('prepared statement "s0" already exists at postgresql://postgres.abcd:s3cret@host:6543/postgres password=hunter2'),
      { name: "PrismaClientUnknownRequestError" },
    ));
    expect(detail).toContain("prepared statement");
    expect(detail).not.toContain("s3cret");
    expect(detail).not.toContain("hunter2");
  });
});
