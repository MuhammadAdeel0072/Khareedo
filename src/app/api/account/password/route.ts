import { z } from "zod";
import { requireUser } from "@/lib/auth-guard";
import { rateLimit } from "@/lib/rate-limit";
import { jsonError, jsonOk, handleRoute, parseBody } from "@/lib/api";
import { passwordSchema } from "@/lib/validation";
import { changePassword } from "@/services/change-password.service";
const schema = z.object({ currentPassword: z.string().min(1).max(72), newPassword: passwordSchema, confirmPassword: z.string().min(1).max(72) })
  .refine((v) => v.newPassword === v.confirmPassword, { message: "Passwords do not match", path: ["confirmPassword"] });
export async function PUT(request: Request) {
  return handleRoute(async () => {
    const user = await requireUser();
    const limit = rateLimit(`account-password:${user.id}`, 5, 15 * 60_000);
    if (!limit.ok) return jsonError(`Too many attempts. Please try again in ${limit.retryAfterSec}s.`, 429, undefined, { headers: { "Retry-After": String(limit.retryAfterSec) } });
    const parsed = await parseBody(request, schema);
    if (parsed.error) return parsed.error;
    const result = await changePassword(user.id, parsed.data.currentPassword, parsed.data.newPassword);
    if (!result.ok) {
      const msg = result.code === "NO_PASSWORD" ? "This account signs in with Google and has no password to change."
        : result.code === "WRONG_CURRENT" ? "Current password is incorrect."
        : result.code === "SAME" ? "New password must be different from the current password."
        : "Password must be at least 8 characters.";
      return jsonError(msg, result.code === "NO_PASSWORD" ? 422 : 400);
    }
    return jsonOk({ message: "Password changed. Please sign in again." });
  });
}
