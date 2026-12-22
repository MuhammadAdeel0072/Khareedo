"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

/** Active when: category link matches ?category= exactly; plain /products
 *  (Shop All) only when no category is selected; "/" only on home. */
export function isNavActive(href: string, pathname: string | null, categoryParam: string | null): boolean {
  const [path, query] = href.split("?");
  if (query) {
    const wanted = new URLSearchParams(query).get("category");
    return pathname === path && Boolean(wanted) && wanted === categoryParam;
  }
  if (href === "/") return pathname === "/";
  if (path === "/products") return pathname === "/products" && !categoryParam;
  return pathname === path;
}

export function useCategoryParam(): string | null {
  return useSearchParams().get("category");
}

export function NavLink({ href, className, activeClassName = "bg-accent text-accent-foreground", children }: { href: string; className?: string; activeClassName?: string; children: React.ReactNode }) {
  const pathname = usePathname(); const category = useCategoryParam();
  const active = isNavActive(href, pathname, category);
  return <Link href={href} aria-current={active ? "page" : undefined} className={cn(className, active && activeClassName)}>{children}</Link>;
}
