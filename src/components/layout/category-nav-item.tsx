"use client";

// Desktop category nav item: parents with children render a dropdown whose
// trigger highlights when the parent OR any child category is selected
// (previously parents like Watches never highlighted).
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { usePathname } from "next/navigation";
import { NavLink, useCategoryParam } from "@/components/layout/nav-link";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { CategoryNode } from "@/services/categories.service";

const itemClass = "rounded-md px-3 py-1.5 transition-colors hover:bg-accent hover:text-accent-foreground";

export function CategoryNavItem({ cat }: { cat: CategoryNode }) {
  const pathname = usePathname();
  const category = useCategoryParam();
  if (cat.children.length === 0) {
    return <NavLink href={`/products?category=${cat.slug}`} className={itemClass}>{cat.name}</NavLink>;
  }
  const active =
    pathname === "/products" &&
    Boolean(category) &&
    (category === cat.slug || cat.children.some((c) => c.slug === category));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-current={active ? "page" : undefined}
        className={cn("flex items-center gap-1 outline-none", itemClass, active && "bg-accent text-accent-foreground")}
      >
        {cat.name}
        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuItem asChild>
          <Link href={`/products?category=${cat.slug}`}>All {cat.name}</Link>
        </DropdownMenuItem>
        {cat.children.map((child) => (
          <DropdownMenuItem key={child.id} asChild>
            <Link href={`/products?category=${child.slug}`}>{child.name}</Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
