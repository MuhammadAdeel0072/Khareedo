// Integration test — one online payment through the real routes, pages and
// worker: POST /api/checkout/safepay/session → hosted checkout → return page,
// cancel page or signed webhook → order state. Only Safepay's HTTP endpoints
// (global fetch), the session and Next's request context are faked.
//
// SAFEPAY_SITE_ORIGIN is deliberately NOT set: .env.example documents it as
// optional, and every other Safepay suite sets it, which once hid that all
// payment evidence was discarded without it. Run with: npm run test:db
import { createHmac, randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { assertDisposableTestDatabase } from "../helpers/disposable-sqlite.mjs";

const request = vi.hoisted(() => {
  Object.assign(process.env, {
    SAFEPAY_ENVIRONMENT: "sandbox",
    SAFEPAY_ENTRY_MODE: "flex",
    SAFEPAY_MERCHANT_API_KEY: "synthetic-public",
    SAFEPAY_SECRET_KEY: "synthetic-secret",
    SAFEPAY_RETURN_STATE_SECRET: "synthetic-independent-return-key-at-least-32-bytes",
    SAFEPAY_MERCHANT_ACCOUNT_REF: "", // optional: left empty as in .env.example
    SAFEPAY_WEBHOOK_SECRET: "synthetic-webhook-secret-0123456789abcdef",
    PAYMENT_PAYLOAD_KEY: Buffer.alloc(32, 9).toString("base64"),
  });
  delete process.env.SAFEPAY_SITE_ORIGIN;
  return { user: null as null | { id: string }, cartId: "", cookies: new Map<string, string>() };
});

vi.mock("@/lib/db", async () => {
  const { PrismaClient } = await import("../../generated/sqlite-client");
  return { db: new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } }) };
});
vi.mock("@/lib/auth-guard", () => ({ getSessionUser: async () => request.user }));
vi.mock("@/services/cart.service", async (original) => ({
  ...(await original<typeof import("@/services/cart.service")>()),
  resolveCart: async () => ({ id: request.cartId, isGuest: false }),
}));
vi.mock("@/services/settings.service", () => ({
  getSettings: async () => ({
    delivery_fee_standard: 0, delivery_fee_express: 0, free_delivery_threshold: 0,
    gift_wrap_enabled: false, gift_wrap_charge: 0,
  }),
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({
    get: (name: string) => request.cookies.has(name) ? { name, value: request.cookies.get(name) } : undefined,
  }),
}));

import { db } from "@/lib/db";
import { POST as startSession } from "@/app/api/checkout/safepay/session/route";
import { POST as receiveWebhook } from "@/app/api/webhooks/safepay/route";
import SafepayReturnPage from "@/app/(store)/checkout/safepay/return/page";
import SafepayCancelPage from "@/app/(store)/checkout/safepay/cancel/page";
import { createPaymentMaintenanceRunner } from "@/services/payment-maintenance.service";

assertDisposableTestDatabase();

const EMAIL = "safepay-flow@example.invalid";
const created = { users: [] as string[], products: [] as string[], categories: [] as string[] };

// ── Fake Safepay sandbox ──
const safepay = { state: "TRACKER_STARTED", amount: 0, reachable: true, calls: [] as string[] };
vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
  safepay.calls.push(`${init.method} ${url.origin}${url.pathname}`);
  if (!safepay.reachable) throw new Error("offline");
  const tracker = (token: string) => ({
    token, environment: "sandbox", state: safepay.state, intent: "CYBERSOURCE", mode: "payment",
    entry_mode: "flex", purchase_totals: { quote_amount: { currency: "PKR", amount: safepay.amount } },
  });
  if (url.pathname === "/order/payments/v3/") {
    safepay.amount = JSON.parse(String(init.body)).amount;
    return Response.json({
      data: { tracker: tracker(`track_${randomUUID()}`), capabilities: { CYBERSOURCE: true } },
      status: { errors: [], message: "success" },
    }, { status: 201 });
  }
  if (url.pathname.endsWith("/metadata")) return Response.json({});
  if (url.pathname === "/client/passport/v1/token") {
    return Response.json({ data: "synthetic-tbt", status: { errors: [] } });
  }
  if (url.pathname.startsWith("/reporter/api/v1/payments/")) {
    return Response.json({ ok: true, data: tracker(url.pathname.split("/").pop()!) });
  }
  throw new Error(`Unexpected provider call: ${url.pathname}`);
});

async function startPayment() {
  const user = await db.user.create({ data: { email: `${randomUUID()}@example.invalid`, emailVerified: new Date() } });
  const category = await db.category.create({ data: { name: `Flow ${randomUUID()}`, slug: randomUUID() } });
  const product = await db.product.create({ data: {
    name: "Flow product", slug: randomUUID(), categoryId: category.id, price: 1000, status: "PUBLISHED",
    inventory: { create: { quantity: 5 } },
  } });
  const cart = await db.cart.create({ data: { userId: user.id, items: { create: { productId: product.id, quantity: 2 } } } });
  created.users.push(user.id); created.products.push(product.id); created.categories.push(category.id);
  request.user = { id: user.id };
  request.cartId = cart.id;

  const response = await startSession(new Request("http://localhost:3000/api/checkout/safepay/session", {
    method: "POST",
    headers: { "Content-Type": "application/json", host: "localhost:3000" },
    body: JSON.stringify({
      idempotencyKey: randomUUID(),
      customer: { name: "Flow Customer", email: EMAIL, phone: "03001234567" },
      address: { fullName: "Flow Customer", phone: "03001234567", line1: "1 Test Street", line2: "",
        city: "Lahore", province: "Punjab", postalCode: "54000" },
      deliveryMethod: "STANDARD", paymentMethod: "ONLINE", giftWrapMessage: "", couponCode: "",
    }),
  }));
  const body = await response.json();
  expect(body).toEqual({ ok: true, reference: expect.any(String), redirectUrl: expect.any(String) });
  const [name, value] = response.headers.get("Set-Cookie")!.split(";")[0].split("=");
  request.cookies.set(name, value);
  const hosted = new URL(body.redirectUrl);
  return {
    hosted, productId: product.id, reference: body.reference as string,
    tracker: hosted.searchParams.get("tracker")!, state: hosted.searchParams.get("redirect_url")!.split("state=")[1],
  };
}
type Started = Awaited<ReturnType<typeof startPayment>>;

/** Safepay calls the public address (a tunnel in local development), never localhost. */
async function webhook(payment: Started, type: "payment.succeeded" | "payment.failed", options: { secret?: string; amount?: number } = {}) {
  const at = { seconds: Math.floor(Date.now() / 1000), nanos: 0 };
  const body = JSON.stringify({
    token: `evt_${randomUUID()}`, version: "2.0.0", merchant_api_key: "synthetic-public", type, created_at: at,
    data: type === "payment.succeeded"
      ? { tracker: payment.tracker, intent: "CYBERSOURCE", state: "TRACKER_ENDED", currency: "PKR",
          amount: options.amount ?? 200000, charged_at: at }
      : { tracker: payment.tracker, intent: "CYBERSOURCE", state: "TRACKER_ENROLLED", code: 403,
          message: "Declined", failed_at: at },
  });
  const signature = createHmac("sha512", options.secret ?? process.env.SAFEPAY_WEBHOOK_SECRET!).update(body).digest("hex");
  const response = await receiveWebhook(new Request("http://tunnel.example.invalid/api/webhooks/safepay", {
    method: "POST",
    headers: { "Content-Type": "application/json", host: "tunnel.example.invalid", "X-SFPY-SIGNATURE": signature },
    body,
  }));
  const result = { status: response.status, code: (await response.json()).code as string };
  await createPaymentMaintenanceRunner().run("process_webhook_inbox", 50);
  return result;
}

const visit = async (page: typeof SafepayReturnPage, payment: Started) =>
  renderToStaticMarkup(await page({ searchParams: Promise.resolve({ state: payment.state, tracker: payment.tracker }) }));

async function orderOf(payment: Started) {
  const order = await db.order.findUniqueOrThrow({ where: { reference: payment.reference },
    include: { payments: true, items: { include: { inventoryReservation: true } } } });
  const stock = await db.inventory.findFirstOrThrow({ where: { productId: payment.productId } });
  return { status: order.status, paymentStatus: order.paymentStatus, review: order.paymentReviewStatus,
    attempt: order.payments[0].status, hold: order.items[0].inventoryReservation!.state, stock: stock.quantity };
}
const awaitingPayment = { status: "PENDING", paymentStatus: "PENDING", review: "CLEAR", attempt: "PENDING", hold: "HELD", stock: 3 };
const paid = { status: "CONFIRMED", paymentStatus: "PAID", review: "CLEAR", attempt: "PAID", hold: "CONSUMED", stock: 3 };

beforeEach(() => {
  Object.assign(safepay, { state: "TRACKER_STARTED", reachable: true, calls: [] });
  request.cookies.clear();
});

afterAll(async () => {
  const orders = (await db.order.findMany({ where: { userId: { in: created.users } }, select: { id: true } })).map(o => o.id);
  await db.emailOutbox.deleteMany({ where: { email: EMAIL } });
  await db.paymentEvidence.deleteMany({ where: { payment: { orderId: { in: orders } } } });
  await db.paymentWebhookEvent.deleteMany({ where: { merchantAccountRef: "khareedo-sandbox" } });
  await db.inventoryReservation.deleteMany({ where: { orderItem: { orderId: { in: orders } } } });
  await db.order.updateMany({ where: { id: { in: orders } }, data: { activePaymentId: null, acceptedPaymentId: null, paymentOwnerOrderId: null } });
  await db.order.deleteMany({ where: { id: { in: orders } } });
  await db.cart.deleteMany({ where: { userId: { in: created.users } } });
  await db.product.deleteMany({ where: { id: { in: created.products } } });
  await db.category.deleteMany({ where: { id: { in: created.categories } } });
  await db.user.deleteMany({ where: { id: { in: created.users } } });
  await db.$disconnect();
  vi.unstubAllGlobals();
});

describe("Safepay sandbox payment flow without SAFEPAY_SITE_ORIGIN (integration)", () => {
  it("sends the customer to the sandbox and leaves the order unpaid", async () => {
    const payment = await startPayment();
    expect(payment.hosted.origin + payment.hosted.pathname).toBe("https://sandbox.api.getsafepay.com/embedded/");
    expect(payment.hosted.searchParams.get("environment")).toBe("sandbox");
    expect(payment.hosted.searchParams.get("redirect_url")).toMatch(/^http:\/\/localhost:3000\/checkout\/safepay\/return\?/);
    expect(payment.hosted.searchParams.get("cancel_url")).toMatch(/^http:\/\/localhost:3000\/checkout\/safepay\/cancel\?/);
    expect(safepay.calls.every(call => call.includes("https://sandbox.api.getsafepay.com/"))).toBe(true);
    expect(safepay.amount).toBe(200000);
    expect(await orderOf(payment)).toEqual(awaitingPayment);
  });

  it("success: a signed webhook confirms the order once, even when redelivered", async () => {
    const payment = await startPayment();
    expect(await webhook(payment, "payment.succeeded")).toEqual({ status: 200, code: "stored" });
    expect(await orderOf(payment)).toEqual(paid);
    await webhook(payment, "payment.succeeded");
    expect(await orderOf(payment)).toEqual(paid);
    expect(await visit(SafepayReturnPage, payment)).toContain("Payment verified");
  });

  it("success without a webhook: the return page asks Safepay and confirms the order", async () => {
    const payment = await startPayment();
    safepay.state = "TRACKER_ENDED";
    expect(await visit(SafepayReturnPage, payment)).toContain("Payment verified");
    expect(await orderOf(payment)).toEqual(paid);
  });

  it("pending: returning without paying, or while Safepay is unreachable, never confirms the order", async () => {
    const unpaid = await startPayment();
    expect(await visit(SafepayReturnPage, unpaid)).toContain("Payment verification pending");
    expect(await orderOf(unpaid)).toEqual(awaitingPayment);

    const offline = await startPayment();
    safepay.reachable = false;
    expect(await visit(SafepayReturnPage, offline)).toContain("Payment verification pending");
    expect(await orderOf(offline)).toEqual(awaitingPayment);
  });

  it("failed: a declined card leaves the order unpaid, and a later successful try still settles", async () => {
    const payment = await startPayment();
    expect(await webhook(payment, "payment.failed")).toEqual({ status: 200, code: "stored" });
    expect(await orderOf(payment)).toEqual(awaitingPayment);
    await webhook(payment, "payment.succeeded");
    expect(await orderOf(payment)).toEqual(paid);
  });

  it("cancelled: the order closes unpaid, and a late capture goes to review instead of confirming it", async () => {
    const payment = await startPayment();
    expect(await visit(SafepayCancelPage, payment)).toContain("payment under review");
    const closed = { ...awaitingPayment, status: "CANCELLED", review: "REQUIRED" };
    expect(await orderOf(payment)).toEqual(closed);
    await webhook(payment, "payment.succeeded");
    const after = await orderOf(payment);
    expect(after).toMatchObject({ status: "CANCELLED", review: "REQUIRED", stock: 3 });
    expect(after.paymentStatus).not.toBe("PAID");
  });

  it("forged or wrong-amount webhooks never mark an order paid", async () => {
    const payment = await startPayment();
    expect((await webhook(payment, "payment.succeeded", { secret: "not-the-webhook-secret-000000" })).code).toBe("quarantined");
    expect((await webhook(payment, "payment.succeeded", { amount: 100 })).code).toBe("quarantined");
    expect(await orderOf(payment)).toEqual(awaitingPayment);
  });
});
