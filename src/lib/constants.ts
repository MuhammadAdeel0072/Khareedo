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
 * can name environment variables (SMTP_HOST, RESEND_API_KEY, …). Those
 * names are deployment internals, not something the admin UI prints. */
export function sanitizeOutboxError(error: string | null | undefined): string {
  if (!error) return "—";
  return error.replace(/\b[A-Z][A-Z0-9]+(?:_[A-Z0-9]+)+\b/g, "email configuration");
}
