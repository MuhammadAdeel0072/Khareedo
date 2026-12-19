// Vercel Cron: one bounded payment-maintenance sweep (same plan/batches as
// the in-process worker, which does not run on Vercel). Authorized only by
// CRON_SECRET bearer (fail closed when unset). Response carries counts and
// action names only — never payment/customer data.
import { cronUnauthorized, isAuthorizedCronRequest } from "@/lib/cron-auth";
import { captureError } from "@/lib/error-monitoring";
import { createPaymentMaintenanceRunner } from "@/services/payment-maintenance.service";
import { PAYMENT_MAINTENANCE_SWEEP_PLAN } from "@/services/payment-maintenance-worker.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) return cronUnauthorized();
  try {
    const runner = createPaymentMaintenanceRunner();
    const actions: string[] = [];
    for (const step of PAYMENT_MAINTENANCE_SWEEP_PLAN) {
      await runner.run(step.action, step.batch);
      actions.push(step.action);
    }
    return Response.json(
      { ok: true, actions },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    captureError(error, { operation: "cron-payment-maintenance" });
    return Response.json(
      { ok: false, code: "CRON_FAILED" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
