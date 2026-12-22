// Admin payment-review queue (Phase 3, H-16). Search/filter/pagination are
// URL-driven like the orders list, so cases beyond the first page are
// reachable and refresh/Back stay consistent.
import Link from "next/link";
import { listPaymentReviewCasesPage, listPaymentReviewReasons } from "@/services/payment-review.service";
import { PAYMENT_REVIEW_REASONS, paymentReviewReasonLabel } from "@/lib/constants";
import { PaymentReviewQueue } from "@/components/admin/payment-review-queue";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requireAdminPage } from "@/lib/auth-guard";

export const dynamic = "force-dynamic";
export const metadata = { title: "Payment review · Admin" };


export default async function AdminPaymentReviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAdminPage();
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim() : "";
  // Filter options = known codes ∪ codes actually in the queue, so a
  // live reason (e.g. PROVIDER_FINALITY_NOT_CONFIRMED) is always
  // selectable. The param itself only needs to look like a code.
  const actualReasons = await listPaymentReviewReasons();
  const reasons = [...new Set([...PAYMENT_REVIEW_REASONS, ...actualReasons])].sort(
    (a, b) => paymentReviewReasonLabel(a).localeCompare(paymentReviewReasonLabel(b))
  );
  const reason =
    typeof params.reason === "string" && /^[A-Z0-9_]+$/.test(params.reason)
      ? params.reason
      : "";
  const page = Number(typeof params.page === "string" ? params.page : "1") || 1;
  const result = await listPaymentReviewCasesPage({
    q: q || undefined,
    reason: reason || undefined,
    page,
  });

  const buildUrl = (p: number) => {
    const sp = new URLSearchParams();
    if (q) sp.set("q", q);
    if (reason) sp.set("reason", reason);
    if (p > 1) sp.set("page", String(p));
    const qs = sp.toString();
    return qs ? `/admin/payments/review?${qs}` : "/admin/payments/review";
  };

  return (
    <div className="p-4 sm:p-6">
      <div className="mx-auto max-w-4xl">
        <form
          action="/admin/payments/review"
          method="get"
          className="mb-4 flex flex-wrap items-center gap-2"
          role="search"
        >
          <Input
            name="q"
            defaultValue={q}
            placeholder="Search reference, customer, email…"
            aria-label="Search payment review cases"
            className="min-w-52 flex-1"
            type="search"
          />
          <select
            name="reason"
            defaultValue={reason}
            aria-label="Filter by review reason"
            className="h-10 rounded-md border border-input bg-card px-2 text-sm"
          >
            <option value="">All reasons</option>
            {reasons.map((r) => (
              <option key={r} value={r}>
                {paymentReviewReasonLabel(r)}
              </option>
            ))}
          </select>
          <Button type="submit" variant="secondary">
            Search
          </Button>
          {(q || reason) && (
            <Button asChild variant="ghost">
              <Link href="/admin/payments/review">Clear</Link>
            </Button>
          )}
        </form>
        <p className="mb-3 text-xs text-muted-foreground" role="status">
          {result.total} case{result.total === 1 ? "" : "s"}
          {q || reason ? " matching your search/filter" : " waiting for review"}
          {result.pages > 1 ? ` · page ${result.page} of ${result.pages}` : ""}
        </p>
        <PaymentReviewQueue cases={result.items} />
        {result.pages > 1 && (
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {Array.from({ length: result.pages }, (_, i) => i + 1).map((p) => (
              <Link
                key={p}
                href={buildUrl(p)}
                className={`flex h-9 w-9 items-center justify-center rounded-md border text-sm font-medium ${
                  p === result.page
                    ? "border-primary bg-primary text-primary-foreground"
                    : "bg-card hover:bg-muted"
                }`}
                aria-current={p === result.page ? "page" : undefined}
              >
                {p}
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
