"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";
export function NavLink({ href, className, activeClassName = "bg-accent text-accent-foreground", children }: { href: string; className?: string; activeClassName?: string; children: React.ReactNode }) {
  const pathname = usePathname(); const params = useSearchParams();
  const [path, query] = href.split("?");
  const active = query ? pathname === path && new URLSearchParams(query).get("category") === params.get("category") && Boolean(params.get("category"))
    : href === "/" ? pathname === "/" : pathname === path;
  return <Link href={href} aria-current={active ? "page" : undefined} className={cn(className, active && activeClassName)}>{children}</Link>;
}
