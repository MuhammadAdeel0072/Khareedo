import { timingSafeEqual } from "node:crypto";

// Authorization for Vercel Cron endpoints. Vercel sends
// `Authorization: Bearer $CRON_SECRET` on every cron invocation when the
// CRON_SECRET env var is set (Vercel cron documentation). Fail closed:
// unset/short secret => no request is authorized. Constant-time compare.
export function isAuthorizedCronRequest(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const header = request.headers.get("authorization");
  if (!header) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const received = Buffer.from(header);
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export function cronUnauthorized(): Response {
  return Response.json(
    { ok: false, code: "UNAUTHORIZED" },
    { status: 401, headers: { "Cache-Control": "no-store" } }
  );
}
