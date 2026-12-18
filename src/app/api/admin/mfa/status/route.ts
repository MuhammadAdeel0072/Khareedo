// Admin MFA status (PR-10). Returns whether the signed-in administrator has
// enrolled in MFA and whether it is enabled. Never includes the TOTP secret,
// recovery codes, or any credential material.
import { requireAdmin } from "@/lib/auth-guard";
import { handleRoute, jsonError, jsonOk } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { getAdminMfaStatus } from "@/services/admin-mfa.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return handleRoute(async () => {
    const user = await requireAdmin();
    // V-11: per-admin read rate limit (60/min), mirroring the admin
    // write routes.
    const limit = rateLimit(`admin-mfa-status-read:${user.id}`, 60, 60_000);
    if (!limit.ok) {
      return jsonError(`Too many requests. Please try again in ${limit.retryAfterSec}s.`, 429, undefined, {
        headers: { "Retry-After": String(limit.retryAfterSec) },
      });
    }
    const status = await getAdminMfaStatus(user.id);
    return jsonOk({ status });
  });
}
