// Khareedo shared constants — single source of truth for statuses & enums.

export const SITE_NAME = "Khareedo";
export const SITE_TAGLINE = "Everyday essentials. Better choices.";

export const ADMIN_PAGE_SIZE = 15;

// Order status state machine (docs/REQUIREMENTS-TRACEABILITY.md §6)
export const ORDER_STATUSES = [
  "PENDING",
  "CONFIRMED",
  "PROCESSING",
  "SHIPPED",
  "DELIVERED",
  "CANCELLED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

// Which transitions an administrator may perform (FR-41, BR-11)
export const ORDER_STATUS_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["PROCESSING", "CANCELLED"],
  PROCESSING: ["SHIPPED", "CANCELLED"],
  SHIPPED: ["DELIVERED"],
  DELIVERED: [],
  CANCELLED: [],
};

// Statuses that are eligible for stock restoration on cancel (BR-11)
export const STOCK_RESTORING_STATUSES: OrderStatus[] = [
  "PENDING",
  "CONFIRMED",
  "PROCESSING",
];

export const PAYMENT_METHODS = ["COD", "ONLINE"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_STATUSES = ["PENDING", "PAID", "FAILED", "REFUNDED", "CANCELLED"] as const;

export const PRODUCT_SORTS = [
  "featured",
  "newest",
  "price-asc",
  "price-desc",
  "rating",
] as const;
export type ProductSort = (typeof PRODUCT_SORTS)[number];

// Order/status badges use four semantic tones only: warning (awaiting action),
// brand tint (in progress), solid brand (completed), destructive (failed /
// cancelled) and muted (terminal-neutral). No per-status rainbow hues.
export const STATUS_BADGE_CLASSES: Record<string, string> = {
  PENDING: "bg-warning/10 text-warning-dark border-warning/30",
  CONFIRMED: "bg-brand-50 text-primary border-primary/20",
  PROCESSING: "bg-brand-50 text-primary border-primary/20",
  SHIPPED: "bg-brand-50 text-primary border-primary/20",
  DELIVERED: "bg-primary text-primary-foreground border-transparent",
  CANCELLED: "bg-destructive/10 text-destructive border-destructive/30",
  PAID: "bg-primary text-primary-foreground border-transparent",
  // Legacy imported rows can carry UNPAID (outside PAYMENT_STATUSES).
  UNPAID: "bg-warning/10 text-warning-dark border-warning/30",
  FAILED: "bg-destructive/10 text-destructive border-destructive/30",
  REFUNDED: "bg-muted text-muted-foreground border-border",
  DRAFT: "bg-muted text-muted-foreground border-border",
  PUBLISHED: "bg-primary text-primary-foreground border-transparent",
  ARCHIVED: "bg-muted text-muted-foreground border-border",
};

/** Human label for a payment method/status value, including legacy
 * imported values (BANK_TRANSFER, UNPAID) outside the current enums.
 * Display-only — stored values are never rewritten. */
export function paymentLabel(value: string | null | undefined): string {
  if (!value) return "Not recorded";
  const known: Record<string, string> = {
    COD: "Cash on Delivery (COD)",
    ONLINE: "Online",
    BANK_TRANSFER: "Bank Transfer",
    UNPAID: "Unpaid",
    PENDING: "Pending",
    PAID: "Paid",
    FAILED: "Failed",
    REFUNDED: "Refunded",
    CANCELLED: "Cancelled",
    SAFEPAY: "Safepay",
  };
  if (known[value]) return known[value];
  return value
    .toLowerCase()
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

/** Effective status of a dated offer (coupon/promotion): the stored
 * isActive flag alone lied after the end date passed. Checkout already
 * enforces the window; this makes the admin badge tell the same truth. */
export function offerWindowStatus(
  isActive: boolean,
  startsAt: string | Date | null | undefined,
  endsAt: string | Date | null | undefined,
  now: Date = new Date(),
  exhausted = false
): "Active" | "Inactive" | "Expired" | "Scheduled" | "Exhausted" {
  if (!isActive) return "Inactive";
  if (exhausted) return "Exhausted";
  if (endsAt && new Date(endsAt) < now) return "Expired";
  if (startsAt && new Date(startsAt) > now) return "Scheduled";
  return "Active";
}

/** Email-outbox last-error text for admin display: raw provider errors
 * can name environment variables (SMTP_HOST, RESEND_API_KEY, …) and list
 * every missing one, which used to render as the same phrase repeated
 * ~18 times. Collapse any configuration error to one clean sentence;
 * other errors keep their text with env names and secret-looking values
 * stripped. */
export function sanitizeOutboxError(error: string | null | undefined): string {
  if (!error?.trim()) return "—";
  const envNames = error.match(/\b[A-Z][A-Z0-9]+(?:_[A-Z0-9]+)+\b/g) ?? [];
  if (envNames.length >= 2 || /not configured|configuration (is )?(missing|incomplete)/i.test(error)) {
    return "Email is not configured on the server. Check the deployment email settings, then retry.";
  }
  const cleaned = error
    .replace(/\b[A-Z][A-Z0-9]+(?:_[A-Z0-9]+)+\b/g, "email configuration")
    .replace(/\b\S*(?:api[_-]?key|secret|token|password)\S*\s*[:=]\s*\S+/gi, "credential redacted")
    .replace(/(email configuration)([\s,;/]+\1)+/gi, "$1")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > 240 ? `${cleaned.slice(0, 237)}…` : cleaned;
}

/** Every payment-review reason code the pipeline can store on an order
 * (settlement, webhook, reservations, refund parking). The admin filter
 * also unions in whatever codes actually exist in the queue, so a code
 * added later still appears instead of being unfilterable. */
export const PAYMENT_REVIEW_REASONS = [
  "PROVIDER_FINALITY_NOT_CONFIRMED",
  "PROVIDER_FINALITY_UNVERIFIED",
  "LATE_CAPTURE",
  "CLOSED_OR_EXPIRED_ORDER",
  "CONFIRMATION_TIMEOUT",
  "EVENT_ID_CONFLICT",
  "IDENTITY_MISMATCH",
  "PAYLOAD_UNAVAILABLE_OR_UNAUTHENTICATED",
  "PROVIDER_VERIFICATION_UNAVAILABLE_OR_INVALID",
  "STALE_REFUND_REQUEST",
  "SUBMIT_OUTCOME_UNKNOWN",
  "AMOUNT_MISMATCH",
  "ORDER_SNAPSHOT_MISMATCH",
  "VERIFIER_REQUIRES_REVIEW",
  "UNCLASSIFIED_FINANCIAL_AMOUNTS",
  "FAILURE_AFTER_CAPTURE",
  "INELIGIBLE_PAYMENT_LIFECYCLE",
  "FAILED_OBSERVATION_HOLDS_RETAINED",
  "RESERVATION_MISMATCH",
  "REVERSAL_HOLDS_RETAINED",
  "REVERSAL_REQUIRES_REVIEW",
  "REFUND_EVIDENCE_CONTRADICTION",
  "REFUND_REQUIRES_REVIEW",
  "REFUND_FOR_UNSETTLED_PAYMENT",
  "REFUND_ROWS_UNRECONCILABLE",
  "EXTERNAL_PARTIAL_REFUND_UNATTRIBUTED",
  "INVALID_REFUND_AMOUNT",
  "REFUND_STATE_CONTRADICTION",
  "REFUND_STATE_AMOUNT_MISMATCH",
  "REFUND_EXCEEDS_CAPTURED",
  "REFUND_AMOUNT_UNMATCHED",
] as const;

/** Human label for a payment-review / checkout-close reason code.
 * Display-only — stored codes are never rewritten. Unknown codes fall
 * back to title-cased words so a new code never shows raw SNAKE_CASE. */
export function paymentReviewReasonLabel(
  code: string | null | undefined
): string {
  if (!code) return "—";
  const known: Record<string, string> = {
    PROVIDER_FINALITY_NOT_CONFIRMED: "Provider has not confirmed the final outcome",
    PROVIDER_FINALITY_UNVERIFIED: "Provider final outcome not verified",
    LATE_CAPTURE: "Payment captured after checkout closed",
    CLOSED_OR_EXPIRED_ORDER: "Payment arrived for a closed or expired order",
    CONFIRMATION_TIMEOUT: "Provider confirmation timed out",
    EVENT_ID_CONFLICT: "Conflicting provider event ID",
    IDENTITY_MISMATCH: "Payment identity does not match the order",
    PAYLOAD_UNAVAILABLE_OR_UNAUTHENTICATED: "Provider payload unavailable or unauthenticated",
    PROVIDER_VERIFICATION_UNAVAILABLE_OR_INVALID: "Provider verification unavailable or invalid",
    STALE_REFUND_REQUEST: "Stale refund request",
    SUBMIT_OUTCOME_UNKNOWN: "Refund submission outcome unknown",
    AMOUNT_MISMATCH: "Amount does not match the order",
    ORDER_SNAPSHOT_MISMATCH: "Order snapshot mismatch",
    VERIFIER_REQUIRES_REVIEW: "Verifier requires manual review",
    UNCLASSIFIED_FINANCIAL_AMOUNTS: "Unclassified financial amounts",
    FAILURE_AFTER_CAPTURE: "Failure reported after capture",
    INELIGIBLE_PAYMENT_LIFECYCLE: "Payment in an ineligible state",
    FAILED_OBSERVATION_HOLDS_RETAINED: "Failed payment — holds retained",
    RESERVATION_MISMATCH: "Coupon/inventory reservation mismatch",
    REVERSAL_HOLDS_RETAINED: "Reversal — holds retained",
    REVERSAL_REQUIRES_REVIEW: "Reversal requires review",
    REFUND_EVIDENCE_CONTRADICTION: "Refund evidence contradicts records",
    REFUND_REQUIRES_REVIEW: "Refund requires review",
    REFUND_FOR_UNSETTLED_PAYMENT: "Refund for an unsettled payment",
    REFUND_ROWS_UNRECONCILABLE: "Refund records cannot be reconciled",
    EXTERNAL_PARTIAL_REFUND_UNATTRIBUTED: "External partial refund not attributed",
    INVALID_REFUND_AMOUNT: "Invalid refund amount",
    REFUND_STATE_CONTRADICTION: "Refund state contradiction",
    REFUND_STATE_AMOUNT_MISMATCH: "Refund state/amount mismatch",
    REFUND_EXCEEDS_CAPTURED: "Refund exceeds captured amount",
    REFUND_AMOUNT_UNMATCHED: "Refund amount does not match",
    EXPIRED: "Checkout expired",
    CANCELLED: "Checkout cancelled",
    CUSTOMER_CANCELLED: "Cancelled by customer",
    ADMIN_CANCELLED: "Cancelled by admin",
  };
  if (known[code]) return known[code];
  return code
    .toLowerCase()
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}
