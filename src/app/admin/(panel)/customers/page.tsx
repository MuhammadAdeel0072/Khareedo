// Admin customers list (FR-45).
import Link from "next/link";
import { Users } from "lucide-react";
import { adminListCustomerSummaries } from "@/services/users.service";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { formatPKR, formatDate, initials } from "@/lib/utils";
import { ExportButtons } from "@/components/admin/export-buttons";
import { requireAdminPage } from "@/lib/auth-guard";

export const dynamic = "force-dynamic";
export const metadata = { title: "Customers · Admin" };

export default async function AdminCustomersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAdminPage();
  const params = await searchParams;
  const page = Number(typeof params.page === "string" ? params.page : "1") || 1;
  const result = await adminListCustomerSummaries({ page });
  const customers = result.items;

  const buildUrl = (p: number) =>
    p > 1 ? `/admin/customers?page=${p}` : "/admin/customers";

  return (
    <div className="p-4 sm:p-6">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">Customers</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {result.total} registered customer{result.total === 1 ? "" : "s"}
            {result.pages > 1 ? <> · page {result.page} of {result.pages}</> : null}
          </p>
        </div>
        <ExportButtons type="customers" formats={["xlsx"]} />
      </div>

      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <th className="px-4 py-3 font-semibold">Customer</th>
              <th className="px-4 py-3 font-semibold">Phone</th>
              <th className="px-4 py-3 font-semibold">Orders</th>
              <th className="px-4 py-3 font-semibold">Total spent</th>
              <th className="px-4 py-3 font-semibold">Addresses</th>
              <th className="px-4 py-3 font-semibold">Joined</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {customers.map((c) => (
                <tr key={c.id} className="hover:bg-muted/40">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <Avatar className="h-9 w-9">
                        <AvatarFallback className="bg-primary text-xs font-bold text-primary-foreground">
                          {initials(c.name ?? c.email)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <Link href={`/admin/customers/${c.id}`} className="truncate font-medium text-primary hover:underline">
                          {c.name ?? "—"}
                        </Link>
                        <p className="truncate text-xs text-muted-foreground">{c.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{c.phone ?? "—"}</td>
                  <td className="px-4 py-3">
                    <span className="inline-flex min-w-7 items-center justify-center rounded-full bg-brand-50 px-2 py-0.5 text-xs font-bold text-primary">{c.orderCount}</span>
                  </td>
                  <td className="px-4 py-3 font-semibold">{formatPKR(c.totalSpent)}</td>
                  <td className="px-4 py-3 text-muted-foreground">{c.addressCount}</td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">{formatDate(c.createdAt)}</td>
                </tr>
            ))}
            {customers.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-14 text-center">
                  <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-primary" aria-hidden="true">
                    <Users className="h-5 w-5" />
                  </span>
                  <p className="mt-4 font-semibold">No registered customers yet</p>
                  <p className="mt-1 text-sm text-muted-foreground">Customers who create an account will appear here.</p>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {result.pages > 1 && (
        <div className="mt-4 flex justify-center gap-2">
          {Array.from({ length: result.pages }, (_, i) => i + 1).map((p) => (
            <Link
              key={p}
              href={buildUrl(p)}
              className={`flex h-9 w-9 items-center justify-center rounded-md border text-sm font-medium ${
                p === result.page ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted"
              }`}
              aria-current={p === result.page ? "page" : undefined}
            >
              {p}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
