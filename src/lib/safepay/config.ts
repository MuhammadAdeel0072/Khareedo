import "server-only";
import { createHmac } from "node:crypto";

const HOSTS = {
  sandbox: { api: "https://sandbox.api.getsafepay.com", checkout: "https://sandbox.api.getsafepay.com/embedded/" },
  production: { api: "https://api.getsafepay.com", checkout: "https://getsafepay.com/embedded/" },
} as const;

export type SafepayEnvironment = keyof typeof HOSTS;
export type SafepayEntryMode = "flex" | "raw";

export interface SafepayConfig {
  readonly environment: SafepayEnvironment;
  readonly apiOrigin: string;
  readonly checkoutUrl: string;
  readonly entryMode: SafepayEntryMode;
  readonly merchantAccountRef: string;
  readonly siteOrigin: string;
  readonly timeoutMs: number;
  merchantApiKey(): string;
  requestHeaders(): Headers;
  signReturnState(bytes: string): Buffer;
  toJSON(): Record<string, unknown>;
}

export class SafepayConfigurationError extends Error {
  /** Name of the variable at fault, for server logs. Never its value. */
  constructor(readonly variable?: string) {
    super("Safepay server configuration is incomplete or invalid.");
    this.name = "SafepayConfigurationError";
  }
}

function opaque(
  env: Readonly<Record<string, string | undefined>>, variable: string, min = 1, max = 4096,
): string {
  const value = env[variable];
  if (!value || value.length < min || value.length > max || /[^\x21-\x7e]/.test(value)) {
    throw new SafepayConfigurationError(variable);
  }
  return value;
}

// Our own name for the Safepay account, stored with every payment and compared with it
// again at verification and refund. Safepay never receives it or asks for it, so it is
// optional. Do not change this default: existing payments are recorded under it and
// would stop matching.
const defaultMerchantAccountRef = (environment: SafepayEnvironment) => `khareedo-${environment}`;

// Lazy loading only. Never serialize env, validation inputs, credentials or request headers.
// siteOriginOverride (request-scoped, e.g. derived from proxy headers) wins over the
// SAFEPAY_SITE_ORIGIN env var, which remains for fixed-domain production deploys.
export function loadSafepayConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
  siteOriginOverride?: string,
): SafepayConfig {
  const environment = env.SAFEPAY_ENVIRONMENT;
  const entryMode = env.SAFEPAY_ENTRY_MODE;
  if (environment !== "sandbox" && environment !== "production") throw new SafepayConfigurationError("SAFEPAY_ENVIRONMENT");
  if (entryMode !== "flex" && entryMode !== "raw") throw new SafepayConfigurationError("SAFEPAY_ENTRY_MODE");
  const publicKey = opaque(env, "SAFEPAY_MERCHANT_API_KEY");
  const secretKey = opaque(env, "SAFEPAY_SECRET_KEY");
  const stateSecret = opaque(env, "SAFEPAY_RETURN_STATE_SECRET", 32);
  const merchantAccountRef = env.SAFEPAY_MERCHANT_ACCOUNT_REF
    ? opaque(env, "SAFEPAY_MERCHANT_ACCOUNT_REF", 1, 128)
    : defaultMerchantAccountRef(environment);
  if (stateSecret === secretKey || stateSecret === publicKey) throw new SafepayConfigurationError("SAFEPAY_RETURN_STATE_SECRET");
  let site: URL;
  try { site = new URL(siteOriginOverride ?? env.SAFEPAY_SITE_ORIGIN ?? ""); } catch { throw new SafepayConfigurationError("SAFEPAY_SITE_ORIGIN"); }
  if (site.username || site.password || site.search || site.hash || site.pathname !== "/" ||
      (site.protocol !== "https:" && !(environment === "sandbox" && site.protocol === "http:" &&
        (site.hostname === "localhost" || site.hostname === "127.0.0.1")))) {
    throw new SafepayConfigurationError("SAFEPAY_SITE_ORIGIN");
  }
  const timeoutMs = env.SAFEPAY_TIMEOUT_MS === undefined ? 10000 : Number(env.SAFEPAY_TIMEOUT_MS);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 30000) throw new SafepayConfigurationError("SAFEPAY_TIMEOUT_MS");
  const config: SafepayConfig = {
    environment, apiOrigin: HOSTS[environment].api, checkoutUrl: HOSTS[environment].checkout,
    entryMode, merchantAccountRef, siteOrigin: site.origin, timeoutMs,
    merchantApiKey: () => publicKey,
    requestHeaders: () => new Headers({ Accept: "application/json", "X-SFPY-MERCHANT-SECRET": secretKey }),
    signReturnState: (bytes) => createHmac("sha256", stateSecret).update(bytes).digest(),
    toJSON: () => ({ environment, entryMode, merchantAccountRef, configured: true }),
  };
  return Object.freeze(config);
}

const reportedVariables = new Set<string | undefined>();

// Pass the same request-derived origin as the session route, so checkout offers online
// payment exactly when a session can be created. The reason is logged once per variable:
// without it, a missing value only showed up as "Coming soon" at checkout.
export function isSafepaySandboxSessionConfigured(
  env: Readonly<Record<string, string | undefined>> = process.env,
  siteOriginOverride?: string,
): boolean {
  if (env.SAFEPAY_ENVIRONMENT !== "sandbox") return false;
  try {
    loadSafepayConfig(env, siteOriginOverride);
    return true;
  } catch (error) {
    if (error instanceof SafepayConfigurationError) {
      if (!reportedVariables.has(error.variable)) {
        reportedVariables.add(error.variable);
        console.warn(error.variable === "SAFEPAY_SITE_ORIGIN"
          ? "[Safepay] Online payment is hidden: the site address must be http://localhost or HTTPS."
          : `[Safepay] Online payment is hidden: ${error.variable} is missing or invalid.`);
      }
      return false;
    }
    throw error;
  }
}

// For callers that never build customer-facing URLs: background sweeps (no request, so no
// visitor origin to derive), evidence verification, and the webhook endpoint (reached
// through whatever public address or tunnel Safepay was given). They must work without
// SAFEPAY_SITE_ORIGIN, which is optional; otherwise valid evidence is discarded. So a non-routable placeholder origin keeps the
// same validation while making it structurally impossible to hand this config to a
// redirect/return builder and produce a usable link.
export function loadSafepayApiOnlyConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): SafepayConfig {
  return loadSafepayConfig(env, "https://api-only-sweep.invalid/");
}

// Safepay dashboard "Developers > Endpoints" shared webhook secret. Kept separate from
// loadSafepayConfig: hosted-session activation and webhook activation are independent phases.
// Returns null when unset; a set-but-invalid secret throws SafepayConfigurationError.
export function loadSafepayWebhookSecret(
  env: Readonly<Record<string, string | undefined>> = process.env,
): string | null {
  if (env.SAFEPAY_WEBHOOK_SECRET === undefined) return null;
  try {
    return opaque(env, "SAFEPAY_WEBHOOK_SECRET", 16);
  } catch (error) {
    if (error instanceof SafepayConfigurationError) throw error;
    throw new SafepayConfigurationError("SAFEPAY_WEBHOOK_SECRET");
  }
}
