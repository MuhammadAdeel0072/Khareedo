// Integration test — "Continue with Google" end to end through the real
// NextAuth handler and the real authOptions, against a disposable SQLite
// database and a fake OpenID Connect server on loopback. No Google account,
// credential or external network is used. Run with: npm run test:db
import { createHash, createSign, generateKeyPairSync, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import { assertDisposableTestDatabase } from "../helpers/disposable-sqlite.mjs";

const CLIENT_ID = "test-client.apps.googleusercontent.com";
const ORIGIN = "http://localhost:3000";

vi.hoisted(() => {
  // src/lib/auth.ts reads these once, at import time.
  process.env.GOOGLE_CLIENT_ID = "test-client.apps.googleusercontent.com";
  process.env.GOOGLE_CLIENT_SECRET = "test-client-secret";
  process.env.NEXTAUTH_SECRET = "integration-test-secret-integration-test-secret";
  process.env.NEXTAUTH_URL = "http://localhost:3000";
});

// auth.ts checks `instanceof Prisma.PrismaClientKnownRequestError`; use the
// error class of the client that actually runs here.
vi.mock("../../generated/postgres-client", async () => import("../../generated/sqlite-client"));
vi.mock("@/lib/db", async () => {
  const { PrismaClient } = await import("../../generated/sqlite-client");
  return {
    db: new PrismaClient({
      datasources: { db: { url: process.env.DATABASE_URL } },
      log: [],
    }),
  };
});

import NextAuth from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";

assertDisposableTestDatabase();

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const suffix = `${Date.now()}-${randomUUID().slice(0, 8)}@google-test.invalid`;
const emailOf = (name: string) => `${name}-${suffix}`;

interface GoogleClaims {
  sub: string;
  email: string;
  email_verified: boolean;
  name?: string;
}
let claims: GoogleClaims;
let issuer = "";
let server: Server;
const tokenRequests: URLSearchParams[] = [];

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
function idToken() {
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: "RS256", kid: "test", typ: "JWT" });
  const body = b64({ iss: issuer, aud: CLIENT_ID, iat: now, exp: now + 300, ...claims });
  const signature = createSign("RSA-SHA256").update(`${head}.${body}`).sign(privateKey, "base64url");
  return `${head}.${body}.${signature}`;
}

/** Minimal browser: a cookie jar around the NextAuth API handler. */
function browser() {
  const jar = new Map<string, string>();
  async function call(
    method: "GET" | "POST",
    nextauth: string[],
    query: Record<string, string> = {},
    body: Record<string, string> = {},
  ) {
    const headers = new Map<string, unknown>();
    let payload: unknown;
    const res = {
      status() { return res; },
      setHeader(key: string, value: unknown) { headers.set(key.toLowerCase(), value); return res; },
      getHeader: (key: string) => headers.get(key.toLowerCase()),
      json(value: unknown) { payload = value; },
      send(value: unknown) { payload = value; },
      end() {},
    };
    const req = { method, query: { ...query, nextauth }, body, cookies: Object.fromEntries(jar), headers: {} };
    await (NextAuth as unknown as (a: unknown, b: unknown, c: unknown) => Promise<void>)(req, res, authOptions);
    for (const cookie of [headers.get("set-cookie") ?? []].flat() as string[]) {
      const [pair] = cookie.split(";");
      const at = pair.indexOf("=");
      const value = decodeURIComponent(pair.slice(at + 1));
      if (value) jar.set(pair.slice(0, at), value);
      else jar.delete(pair.slice(0, at));
    }
    return { payload, location: headers.get("location") as string | undefined };
  }

  async function startGoogle(callbackUrl: string) {
    const { csrfToken } = (await call("GET", ["csrf"])).payload as { csrfToken: string };
    const started = await call("POST", ["signin", "google"], {}, { csrfToken, callbackUrl, json: "true" });
    return new URL((started.payload as { url: string }).url);
  }
  async function signInWithGoogle(callbackUrl = "/account") {
    const authorize = await startGoogle(callbackUrl);
    const done = await call("GET", ["callback", "google"], {
      code: "test-code",
      state: authorize.searchParams.get("state")!,
    });
    return { authorize, location: done.location! };
  }
  /** Follow NextAuth's own error/sign-in hops until the app's page is reached. */
  async function settle(location: string) {
    let url = new URL(location, ORIGIN);
    for (let hop = 0; hop < 4 && url.pathname.startsWith("/api/auth/"); hop++) {
      const next = await call("GET", url.pathname.slice("/api/auth/".length).split("/"), Object.fromEntries(url.searchParams));
      url = new URL(next.location!, ORIGIN);
    }
    return url;
  }
  const session = async () =>
    (await call("GET", ["session"])).payload as { user?: { id: string; role: string; email: string } };
  return { call, startGoogle, signInWithGoogle, settle, session };
}

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      if (req.url === "/.well-known/openid-configuration") {
        res.end(JSON.stringify({
          issuer,
          authorization_endpoint: `${issuer}/authorize`,
          token_endpoint: `${issuer}/token`,
          jwks_uri: `${issuer}/jwks`,
          response_types_supported: ["code"],
          id_token_signing_alg_values_supported: ["RS256"],
        }));
      } else if (req.url === "/jwks") {
        res.end(JSON.stringify({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "test", alg: "RS256", use: "sig" }] }));
      } else if (req.url === "/token") {
        tokenRequests.push(new URLSearchParams(raw));
        res.end(JSON.stringify({ access_token: "test-access", token_type: "Bearer", expires_in: 300, id_token: idToken() }));
      } else {
        res.statusCode = 404;
        res.end("{}");
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const google = authOptions.providers.find((p) => p.id === "google") as unknown as { options: Record<string, unknown> };
  google.options.wellKnown = `${issuer}/.well-known/openid-configuration`;
});

beforeEach(() => {
  tokenRequests.length = 0;
});

afterAll(async () => {
  await db.user.deleteMany({ where: { email: { endsWith: suffix } } });
  await db.$disconnect();
  await new Promise((resolve) => server.close(resolve));
});

describe("Continue with Google (integration)", () => {
  it("starts the flow with the registered redirect URI, PKCE, state and an account chooser", async () => {
    claims = { sub: "unused", email: emailOf("unused"), email_verified: true };
    const authorize = await browser().startGoogle("/checkout");
    const params = authorize.searchParams;
    expect(params.get("client_id")).toBe(CLIENT_ID);
    expect(params.get("redirect_uri")).toBe(`${ORIGIN}/api/auth/callback/google`);
    expect(params.get("scope")).toBe("openid email profile");
    expect(params.get("response_type")).toBe("code");
    expect(params.get("code_challenge_method")).toBe("S256");
    expect(params.get("state")).toBeTruthy();
    expect(params.get("prompt")).toBe("select_account");
    expect(authorize.href).not.toContain("test-client-secret");
  });

  it("registers a new verified customer, signs them in and returns to the requested page", async () => {
    const email = emailOf("new");
    claims = { sub: `sub-${email}`, email: email.toUpperCase(), email_verified: true, name: "New Customer" };
    const visitor = browser();
    const { authorize, location } = await visitor.signInWithGoogle("/checkout");
    expect(location).toBe(`${ORIGIN}/checkout`);

    const verifier = tokenRequests[0].get("code_verifier")!;
    expect(createHash("sha256").update(verifier).digest("base64url")).toBe(authorize.searchParams.get("code_challenge"));

    const user = await db.user.findUniqueOrThrow({ where: { email }, include: { oauthAccounts: true } });
    expect(user).toMatchObject({ role: "CUSTOMER", name: "New Customer", passwordHash: null });
    expect(user.emailVerified).toBeInstanceOf(Date);
    expect(user.oauthAccounts).toMatchObject([{ provider: "google", providerAccountId: `sub-${email}` }]);
    expect((await visitor.session()).user).toMatchObject({ id: user.id, role: "CUSTOMER" });
  });

  it("recognises a returning customer by Google ID, even after their Google email changed", async () => {
    const email = emailOf("returning");
    claims = { sub: `sub-${email}`, email, email_verified: true };
    await browser().signInWithGoogle();
    const first = await db.user.findUniqueOrThrow({ where: { email } });

    claims = { sub: `sub-${email}`, email: emailOf("renamed"), email_verified: true };
    const again = browser();
    expect((await again.signInWithGoogle()).location).toBe(`${ORIGIN}/account`);
    expect((await again.session()).user?.id).toBe(first.id);
    expect(await db.user.findUnique({ where: { email: emailOf("renamed") } })).toBeNull();
  });

  it("does not link or alter an existing password account, and keeps the destination", async () => {
    const email = emailOf("password");
    const passwordHash = await bcrypt.hash("ExistingPassword123", 4);
    const existing = await db.user.create({ data: { email, name: "Existing", passwordHash, emailVerified: new Date() } });
    claims = { sub: `sub-${email}`, email, email_verified: true, name: "Someone" };

    const visitor = browser();
    const landed = await visitor.settle((await visitor.signInWithGoogle("/checkout")).location);
    expect(landed.pathname).toBe("/login");
    expect(landed.searchParams.get("error")).toBe("OAuthAccountNotLinked");
    expect(landed.searchParams.get("callbackUrl")).toBe(`${ORIGIN}/checkout`);

    expect((await visitor.session()).user).toBeUndefined();
    expect(await db.user.findUniqueOrThrow({ where: { email } })).toEqual(existing);
    expect(await db.oAuthAccount.count({ where: { userId: existing.id } })).toBe(0);
  });

  it("refuses an email Google has not verified and creates nothing", async () => {
    const email = emailOf("unverified");
    claims = { sub: `sub-${email}`, email, email_verified: false };
    const visitor = browser();
    const landed = await visitor.settle((await visitor.signInWithGoogle("/checkout")).location);
    expect(landed.searchParams.get("error")).toBe("GoogleEmailNotVerified");
    expect(landed.searchParams.get("callbackUrl")).toBe(`${ORIGIN}/checkout`);
    expect(await db.user.findUnique({ where: { email } })).toBeNull();
    expect((await visitor.session()).user).toBeUndefined();
  });

  it("returns a cancelled sign-in to the login page with the destination kept", async () => {
    const visitor = browser();
    const authorize = await visitor.startGoogle("/checkout");
    const cancelled = await visitor.call("GET", ["callback", "google"], {
      error: "access_denied",
      state: authorize.searchParams.get("state")!,
    });
    const landed = await visitor.settle(cancelled.location!);
    expect(landed.pathname).toBe("/login");
    expect(landed.searchParams.get("error")).toBeTruthy();
    expect(landed.searchParams.get("callbackUrl")).toBe(`${ORIGIN}/checkout`);
  });

  it("rejects a forged state without contacting the token endpoint", async () => {
    const email = emailOf("forged");
    claims = { sub: `sub-${email}`, email, email_verified: true };
    const visitor = browser();
    await visitor.startGoogle("/account");
    await visitor.call("GET", ["callback", "google"], { code: "test-code", state: "forged" });
    expect(tokenRequests).toHaveLength(0);
    expect(await db.user.findUnique({ where: { email } })).toBeNull();
    expect((await visitor.session()).user).toBeUndefined();
  });

  it("never redirects to another site after sign-in", async () => {
    const email = emailOf("redirect");
    claims = { sub: `sub-${email}`, email, email_verified: true };
    const { location } = await browser().signInWithGoogle("https://attacker.example/steal");
    expect(new URL(location).origin).toBe(ORIGIN);
  });
});
