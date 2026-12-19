// Vercel Cron: one bounded email-outbox delivery batch. On Vercel the
// in-process interval worker does not run (see src/instrumentation.ts), so
// this scheduled endpoint is what delivers queued mail there. Authorized
// only by CRON_SECRET bearer (fail closed when unset).
import { cronUnauthorized, isAuthorizedCronRequest } from "@/lib/cron-auth";
import { captureError } from "@/lib/error-monitoring";
import { deliverPendingOutboxEmails } from "@/services/email-outbox.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) return cronUnauthorized();
  try {
    const result = await deliverPendingOutboxEmails(25);
    return Response.json(
      { ok: true, ...result },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    captureError(error, { operation: "cron-email-outbox" });
    return Response.json(
      { ok: false, code: "CRON_FAILED" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
