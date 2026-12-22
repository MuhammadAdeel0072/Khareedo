const CALLBACK_ORIGIN = "https://khareedo.invalid";

/**
 * Reduce a callback URL to a local path. `siteOrigin` additionally accepts an
 * absolute URL on this site: NextAuth returns that form after a provider error.
 */
export function safeCallbackUrl(
  value: string | null | undefined,
  fallback = "/account",
  siteOrigin?: string,
) {
  if (!value) return fallback;
  try {
    const url = new URL(value, CALLBACK_ORIGIN);
    if (url.origin !== CALLBACK_ORIGIN && url.origin !== siteOrigin) return fallback;
    // "/.//host" normalises to "//host", which browsers treat as another site.
    if (url.pathname.startsWith("//")) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}

/**
 * Where /login and /register send someone who is already signed in. Falls back
 * when the destination is itself a sign-in page, which would redirect forever.
 */
export function signedInDestination(
  callbackUrl: string | string[] | undefined,
  siteOrigin?: string,
) {
  const target = safeCallbackUrl(
    typeof callbackUrl === "string" ? callbackUrl : null,
    "/account",
    siteOrigin,
  );
  return /^\/(login|register)(?:[/?#]|$)/.test(target) ? "/account" : target;
}

/** Sign-in link that returns the visitor to the page they are on. Browser only. */
export function loginHrefForCurrentPage() {
  const here = `${window.location.pathname}${window.location.search}`;
  return `/login?callbackUrl=${encodeURIComponent(here)}`;
}
