// Deployment URL helpers (Phase 2, area F).
//
// The app must know whether it is served over HTTPS to set the Secure flag
// on its cookies. The only reliable signal available to the application is
// NEXTAUTH_URL: it is the operator-configured canonical origin. When it
// starts with https://, the deployment is HTTPS; anything else (unset,
// http://localhost:3000, a preview http URL) is not treated as HTTPS, so
// cookies stay readable over plain HTTP in dev/preview — where Secure
// would silently break sign-in and the guest cart.
//
// This is a deployment signal, not a request signal: it does not read
// X-Forwarded-Proto (client-controlled unless a trusted proxy overwrites
// it — see src/lib/trusted-proxy.ts).
type SiteEnv = {
  NEXTAUTH_URL?: string;
  VERCEL?: string;
  VERCEL_ENV?: string;
  VERCEL_URL?: string;
  VERCEL_BRANCH_URL?: string;
  VERCEL_PROJECT_PRODUCTION_URL?: string;
};

function vercelOrigin(env: SiteEnv): string | undefined {
  // Platform-set system vars (enable "System Environment Variables").
  // Production prefers the stable production domain; preview prefers the
  // stable branch URL over the per-deployment URL. Values are hostnames
  // without protocol; Vercel always serves them over HTTPS.
  const host =
    env.VERCEL_ENV === "production"
      ? env.VERCEL_PROJECT_PRODUCTION_URL ?? env.VERCEL_URL
      : env.VERCEL_BRANCH_URL ?? env.VERCEL_URL;
  if (!host || /[\s/]/.test(host)) return undefined;
  return `https://${host}`;
}

export function isHttpsDeployment(env: SiteEnv = process.env): boolean {
  if ((env.NEXTAUTH_URL ?? "").startsWith("https://")) return true;
  return Boolean(vercelOrigin(env));
}

/**
 * The public origin: NEXTAUTH_URL when set (operator-pinned, wins), else the
 * Vercel platform origin, else undefined.
 */
export function siteOrigin(env: SiteEnv = process.env): string | undefined {
  try {
    if (env.NEXTAUTH_URL) return new URL(env.NEXTAUTH_URL).origin;
  } catch {
    return undefined;
  }
  return vercelOrigin(env);
}
