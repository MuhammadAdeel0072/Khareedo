// Admin reports — real database aggregates (FR-45, no fabricated metrics).
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatPKR } from "@/lib/utils";
import { getReportSummary } from "@/services/reports.service";
import { getLowStockProducts } from "@/services/inventory.service";
import NextDynamic from "next/dynamic";
import { ExportButtons } from "@/components/admin/export-buttons";
import { requireAdminPage } from "@/lib/auth-guard";
// Batch 3 perf: the Recharts charts load as a separate chunk instead of in
// this page's initial bundle. Plain next/dynamic (ssr: true) — ssr: false is
// not allowed in Server Components, so the charts still render server-side,
// but their code is split from the page bundle. Imported as `NextDynamic`
// because this file already exports `dynamic = "force-dynamic"` (route
// segment config), which would collide with a `dynamic` import name.
const RevenueChart = NextDynamic(
  () => import("@/components/admin/dashboard-charts").then((m) => m.RevenueChart),
  {
    loading: () => <div aria-hidden="true" className="h-64 w-full animate-pulse rounded-lg bg-muted" />,
  },
);
const StatusDonut = NextDynamic(
  () => import("@/components/admin/dashboard-charts").then((m) => m.StatusDonut),
  {
    loading: () => <div aria-hidden="true" className="mx-auto h-44 w-44 animate-pulse rounded-full bg-muted" />,
  },
);

export const dynamic = "force-dynamic";
export const metadata = { title: "Reports · Admin" };

const STATUS_COLORS: Record<string, string> = {
  DELIVERED: "var(--chart-1)",
  PROCESSING: "var(--chart-3)",
  SHIPPED: "var(--chart-2)",
  PENDING: "var(--chart-4)",
  CONFIRMED: "oklch(0.7 0.1 180)",
  CANCELLED: "var(--chart-5)",
};

export default async function AdminReportsPage() {
  await requireAdminPage();
  const [summary, lowStock] = await Promise.all([
    getReportSummary(),
    getLowStockProducts(8),
  ]);

  // Average order value is the average *paid* order in the same 30-day
  // window as the revenue total (D18): paid revenue divided by every order
  // including unpaid and cancelled ones would understate it.
  const avgOrder = summary.paidOrders > 0 ? Math.round(summary.totalRevenue / summary.paidOrders) : 0;

  return (
    <div className="p-4 sm:p-6">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">Reports</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Operational insights from real store data (last 30 days)
          </p>
        </div>
        <ExportButtons type="reports" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MiniStat label="Revenue (30 days, paid)" value={formatPKR(summary.totalRevenue)} sub="Paid orders only — delivered/confirmed but unpaid orders are in Pending" />
        <MiniStat label="Pending (30 days, unpaid)" value={formatPKR(summary.pendingRevenue)} sub="Unpaid, non-cancelled orders" />
        <MiniStat label="Orders (all time, incl. cancelled)" value={summary.totalOrders.toLocaleString()} sub="Dashboard Total Orders excludes cancelled" />
        <MiniStat label="Average Paid Order Value" value={formatPKR(avgOrder)} sub={`${summary.paidOrders} paid order${summary.paidOrders === 1 ? "" : "s"} in 30 days`} />
      </div>

      <div className="mt-4 grid gap-4 [&>*]:min-w-0 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Revenue Trend</CardTitle>
            <CardDescription>Paid revenue, last 30 days</CardDescription>
          </CardHeader>
          <CardContent>
            <RevenueChart data={summary.revenueByDay} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Orders by Status</CardTitle>
            <CardDescription>All time</CardDescription>
          </CardHeader>
          <CardContent>
            <StatusDonut
              data={summary.byStatus.map((s) => ({
                name: s.status,
                value: s.count,
                color: STATUS_COLORS[s.status] ?? "var(--chart-1)",
              }))}
            />
          </CardContent>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 [&>*]:min-w-0 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Product Performance</CardTitle>
            <CardDescription>Top 8 by units sold, all time, incl. unpaid (excl. cancelled)</CardDescription>
          </CardHeader>
          <CardContent>
            {summary.topProducts.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">No sales data yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="w-8 pb-2 pr-3 font-semibold">#</th>
                    <th className="pb-2 font-semibold">Product</th>
                    <th className="whitespace-nowrap pb-2 pl-3 text-right font-semibold">Units</th>
                    <th className="whitespace-nowrap pb-2 pl-3 text-right font-semibold">Revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {summary.topProducts.map((p, i) => (
                    <tr key={`${p.slug}-${i}`}>
                      <td className="py-2.5 pr-3 text-muted-foreground">{i + 1}</td>
                      <td className="break-words py-2.5 pr-2 font-medium">{p.name}</td>
                      <td className="whitespace-nowrap py-2.5 pl-3 text-right">{p.unitsSold}</td>
                      <td className="whitespace-nowrap py-2.5 pl-3 text-right font-semibold">{formatPKR(p.revenue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Inventory Status</CardTitle>
            <CardDescription>Products needing restock attention</CardDescription>
          </CardHeader>
          <CardContent>
            {lowStock.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">All products are well stocked ✓</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="pb-2 font-semibold">Product</th>
                    <th className="pb-2 text-right font-semibold">Stock</th>
                    <th className="pb-2 text-right font-semibold">Price</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {lowStock.map((p) => (
                    <tr key={p.productId}>
                      <td className="break-words py-2.5 pr-2 font-medium">{p.name}</td>
                      <td className={`py-2.5 text-right font-bold ${p.quantity === 0 ? "text-destructive" : "text-warning"}`}>
                        {p.quantity}
                      </td>
                      <td className="py-2.5 text-right">{formatPKR(p.price)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function MiniStat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 break-words text-xl font-extrabold">{value}</p>
      {sub && <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{sub}</p>}
    </div>
  );
}
