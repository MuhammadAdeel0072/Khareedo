// Admin layout — role-guarded shell (FR-38, NFR-12). The proxy redirects
// non-admins; this layout additionally re-verifies the role server-side.
import { requireAdminPage } from "@/lib/auth-guard";
import { AdminSidebar } from "@/components/admin/admin-sidebar";
import { getPendingOrdersCount } from "@/services/reports.service";
import { countPaymentReviewCases } from "@/services/payment-review.service";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireAdminPage(); // each page repeats this; see the function
  const [pendingOrders, paymentReviewCount] = await Promise.all([
    getPendingOrdersCount(),
    countPaymentReviewCases(),
  ]);

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      <div className="sticky top-0 z-40 lg:sticky lg:top-0 lg:h-screen">
        <AdminSidebar pendingOrders={pendingOrders} paymentReviewCount={paymentReviewCount} />
      </div>
      <main className="min-w-0 flex-1 bg-muted/40">{children}</main>
    </div>
  );
}
