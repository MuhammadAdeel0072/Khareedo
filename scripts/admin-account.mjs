// Create an administrator, or set a new password for an existing one.
//
//   node --env-file=.env scripts/admin-account.mjs --email you@example.com
//   node --env-file=.env scripts/admin-account.mjs --email you@example.com --apply
//   node --env-file=.env scripts/admin-account.mjs --email new@example.com --create --name "Full Name" --apply
//
// Without --apply it only reports what it would do. The password is typed at a
// hidden prompt: it is never an argument, an environment variable, or printed.
// Changing a password signs that administrator out everywhere. Only ADMIN
// accounts can be changed, and a customer is never promoted.
//
// The target is the application database (SUPABASE_POSTGRES_URL), which must
// match NEXT_PUBLIC_SUPABASE_URL. See docs/ADMIN-ACCOUNT.md.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import { validateSeedPassword } from "../src/lib/seed-guards.ts";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class Refusal extends Error {}

/** @param {readonly string[]} argv */
export function parseArgs(argv) {
  const options = { email: "", name: "", create: false, apply: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--create") options.create = true;
    else if (arg === "--apply") options.apply = true;
    else if (arg === "--email" || arg === "--name") options[arg.slice(2)] = (argv[++i] ?? "").trim();
    // Not echoed: it may be a password someone tried to pass as an argument.
    else throw new Refusal("Unknown argument. Use --email, --create, --name and --apply; the password is prompted for.");
  }
  options.email = options.email.toLowerCase();
  if (!EMAIL.test(options.email)) throw new Refusal("A valid --email is required.");
  if (options.create && options.name.length < 2) throw new Refusal('--create also needs --name "Full Name".');
  return options;
}

/**
 * Connection URL for the Supabase project this app is configured for. Refusal
 * messages never contain the URL, because it carries the database password.
 * @param {Readonly<Record<string, string | undefined>>} env
 */
export function supabaseTarget(env) {
  let database, projectRef;
  try {
    database = new URL(env.SUPABASE_POSTGRES_URL ?? "");
    projectRef = new URL(env.NEXT_PUBLIC_SUPABASE_URL ?? "").hostname.split(".")[0];
  } catch {
    throw new Refusal("SUPABASE_POSTGRES_URL and NEXT_PUBLIC_SUPABASE_URL must both be set to valid URLs.");
  }
  const isPostgres = database.protocol === "postgres:" || database.protocol === "postgresql:";
  const isProject =
    database.hostname === `db.${projectRef}.supabase.co` ||
    (database.hostname.endsWith(".pooler.supabase.com") && database.username.endsWith(`.${projectRef}`));
  if (!isPostgres || !isProject) {
    throw new Refusal("SUPABASE_POSTGRES_URL is not the Supabase project named by NEXT_PUBLIC_SUPABASE_URL.");
  }
  if (!env.SUPABASE_DB_CA_CERT) throw new Refusal("SUPABASE_DB_CA_CERT is required to verify the database connection.");
  database.searchParams.set("sslmode", "verify-full");
  database.searchParams.set("sslrootcert", resolve(env.SUPABASE_DB_CA_CERT));
  database.searchParams.set("connection_limit", "1");
  return { url: database.toString(), projectRef };
}

/** @param {string} password */
export function checkPassword(password) {
  const result = validateSeedPassword(password, "The password");
  if (result.status === "missing") throw new Refusal("No password was entered.");
  if (result.status === "invalid") throw new Refusal(result.reason);
  // bcrypt ignores everything after 72 bytes.
  if (Buffer.byteLength(password, "utf8") > 72) throw new Refusal("The password must be at most 72 bytes long.");
}

/** Decide whether the request is allowed. Reads only. */
export async function planAdminAccount(db, { email, create }) {
  const user = await db.user.findUnique({ where: { email }, select: { id: true, role: true } });
  if (create) {
    if (user) throw new Refusal("An account with that email already exists. Nothing was changed.");
    return { action: "create" };
  }
  if (!user) throw new Refusal("No account has that email. Add --create to create an administrator.");
  if (user.role !== "ADMIN") throw new Refusal("That account is not an administrator. Nothing was changed.");
  return { action: "reset", userId: user.id };
}

/** Apply the change and its audit record in one transaction. */
export async function applyAdminAccount(db, { email, name, create, password }) {
  checkPassword(password);
  const passwordHash = await bcrypt.hash(password, 12);
  return db.$transaction(async (tx) => {
    const plan = await planAdminAccount(tx, { email, create });
    // Stamped after hashing, so sessions issued while it ran are invalid too.
    const now = new Date();
    const credentials = { passwordHash, passwordChangedAt: now, emailVerified: now };
    let userId = plan.userId;
    if (plan.action === "create") {
      const user = await tx.user.create({ data: { email, name, role: "ADMIN", ...credentials } });
      userId = user.id;
    } else {
      const updated = await tx.user.updateMany({ where: { id: userId, role: "ADMIN" }, data: credentials });
      if (updated.count !== 1) throw new Refusal("The account changed while this was running. Nothing was changed.");
      await tx.passwordResetToken.deleteMany({ where: { userId } });
    }
    await tx.adminAuditLog.create({
      data: {
        adminUserId: null, // the actor is the person at the terminal, not a signed-in admin
        action: plan.action === "create" ? "admin.account.created" : "admin.account.password_reset",
        targetType: "User",
        targetId: userId,
        userAgent: "scripts/admin-account.mjs",
      },
    });
    return { action: plan.action, userId };
  });
}

/** Read one line without showing it. */
function promptHidden(label) {
  const { stdin, stdout } = process;
  if (!stdin.isTTY) throw new Refusal("Run this in your own terminal window: the password prompt needs a keyboard.");
  return new Promise((done, reject) => {
    let value = "";
    const finish = (settle) => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write("\n");
      settle();
    };
    const onData = (chunk) => {
      for (const key of chunk) {
        if (key === "\r" || key === "\n") return finish(() => done(value));
        if (key === "\u0003") return finish(() => reject(new Refusal("Cancelled. Nothing was changed.")));
        if (key === "\u007f" || key === "\b") value = value.slice(0, -1);
        else if (key >= " ") value += key;
      }
    };
    stdout.write(label);
    stdin.setEncoding("utf8");
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
  });
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const target = supabaseTarget(process.env);
  readFileSync(resolve(process.env.SUPABASE_DB_CA_CERT)); // clear error before connecting
  const { PrismaClient } = await import("../generated/postgres-client/index.js");
  const db = new PrismaClient({ datasources: { db: { url: target.url } }, log: [] });
  try {
    const plan = await planAdminAccount(db, options);
    const what = plan.action === "create" ? "create administrator" : "set a new password for administrator";
    console.log(`Supabase project ${target.projectRef}: ${what} ${options.email}`);
    if (!options.apply) {
      console.log("Nothing was changed. Run again with --apply to do it.");
      return;
    }
    const password = await promptHidden("New password (12-72 characters, hidden): ");
    checkPassword(password);
    if ((await promptHidden("Repeat the password: ")) !== password) throw new Refusal("The passwords do not match. Nothing was changed.");
    await applyAdminAccount(db, { ...options, password });
    console.log("Done. Sign in at /admin/login.");
  } finally {
    await db.$disconnect();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    // Prisma errors can quote connection details, so only refusals are shown as-is.
    console.error(
      error instanceof Refusal
        ? `Refused: ${error.message}`
        : `Failed (${error?.code ?? error?.name ?? "unknown error"}). Nothing was changed.`,
    );
    process.exitCode = 1;
  });
}
