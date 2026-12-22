// Deployment URL helpers (Phase 2, area F).
//
// The app must know whether it is served over HTTPS to set the Secure flag
// on its cookies. The reliable signals are NEXTAUTH_URL (the
// operator-configured canonical origin) and, on Vercel, the platform system
// variables (always HTTPS). When neither says HTTPS (unset,
// http://localhost:3000 local dev), cookies stay readable over plain HTTP
// in dev — where Secure would silently break sign-in and the guest cart.
//
// This is a deployment signal, not a request signal: it does not read
// X-Forwarded-Proto (client-controlled unless a trusted proxy overwrites
// it — see src/lib/trusted-proxy.ts).
//
// Localhost NEXTAUTH_URL on Vercel: a NEXTAUTH_URL copied from a local .env
// (http://localhost:3000) into Vercel Preview/Production must NOT win.
// NextAuth builds the Google OAuth redirect_uri from NEXTAUTH_URL, so a
// localhost value sends the callback to the visitor's own machine and
// sign-in never completes. On Vercel a localhost NEXTAUTH_URL is therefore
// ignored and the platform origin is used; a pinned non-localhost
// NEXTAUTH_URL (production custom domain) still wins. Local dev is
// unaffected: without Vercel system vars, localhost is honoured.
type SiteEnv = {
  NEXTAUTH_URL?: string;
  VERCEL?: string;
  VERCEL_ENV?: string;
  VERCEL_URL?: string;
  VERCEL_BRANCH_URL?: string;
  VERCEL_PROJECT_PRODUCTION_URL?: string;
};

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function isLocalHostname(hostname: string): boolean {
  return LOCAL_HOSTNAMES.has(hostname.toLowerCase());
}

function onVercel(env: SiteEnv): boolean {
  // `vercel dev` runs locally over plain HTTP with VERCEL_ENV=development;
  // that is local dev, not a deployed HTTPS origin.
  if (env.VERCEL_ENV === "development") return false;
  return (
    env.VERCEL === "1" ||
    env.VERCEL_ENV === "preview" ||
    env.VERCEL_ENV === "production"
  );
}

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

/**
 * The NEXTAUTH_URL value that should actually take effect: the pinned
 * origin, except on Vercel where a localhost pin (copied from a local
 * .env) is ignored in favour of the platform origin. Undefined when
 * nothing usable is configured (NextAuth then derives from the request).
 */
export function effectiveNextAuthUrl(
  env: SiteEnv = process.env
): string | undefined {
  const pinned = env.NEXTAUTH_URL?.trim();
  if (pinned) {
    try {
      const parsed = new URL(pinned);
      if (!(onVercel(env) && isLocalHostname(parsed.hostname))) {
        return parsed.origin;
      }
      // Localhost pin on Vercel: fall through to the platform origin.
    } catch {
      // Malformed pin: on Vercel fall back to the platform origin; off
      // Vercel keep the previous behaviour (no origin) so NextAuth
      // reports its own configuration error.
      if (!onVercel(env)) return undefined;
    }
  }
  return vercelOrigin(env);
}

/**
 * Rewrite process.env.NEXTAUTH_URL to the effective value when a localhost
 * pin would otherwise leak into NextAuth (which reads the env var directly
 * to build OAuth redirect URIs). Called once at auth module load. Returns
 * the effective origin, if any. No-op off Vercel and for pinned
 * non-localhost origins.
 */
export function normaliseNextAuthUrlEnv(
  env: SiteEnv = process.env
): string | undefined {
  const effective = effectiveNextAuthUrl(env);
  if (onVercel(env) && env.NEXTAUTH_URL) {
    let pinnedIsLocal = false;
    try {
      pinnedIsLocal = isLocalHostname(new URL(env.NEXTAUTH_URL).hostname);
    } catch {
      pinnedIsLocal = true; // malformed pin on Vercel: replace/remove it
    }
    if (pinnedIsLocal) {
      if (effective) env.NEXTAUTH_URL = effective;
      else delete env.NEXTAUTH_URL;
    }
  }
  return effective;
}

export function isHttpsDeployment(env: SiteEnv = process.env): boolean {
  const effective = effectiveNextAuthUrl(env);
  if (effective?.startsWith("https://")) return true;
  // Vercel preview/production are always served over HTTPS, even if the
  // system URL vars are unavailable and NEXTAUTH_URL still says localhost.
  return onVercel(env);
}

/**
 * Name of the session cookie. Shared by sign-in (src/lib/auth.ts) and the
 * proxy: on Vercel they run in separate functions, and when each worked the
 * name out for itself a signed-in visitor was redirected between a protected
 * page and the login page forever.
 */
export function sessionCookieName(env: SiteEnv = process.env): string {
  return isHttpsDeployment(env) ? "__Secure-next-auth.session-token" : "next-auth.session-token";
}

/**
 * The public origin: the effective NEXTAUTH_URL (operator-pinned wins,
 * localhost pin ignored on Vercel), else the Vercel platform origin, else
 * undefined.
 */
export function siteOrigin(env: SiteEnv = process.env): string | undefined {
  return effectiveNextAuthUrl(env);
}
