"use client";

// Shared state for the product listing's URL-driven controls (filters, sort).
//
// The URL only changes once the server has answered. Until then the controls
// work from the query the customer has already chosen (`params`), so a ticked
// box shows as ticked at once, and a second choice made while the first is
// loading is added to it instead of replacing it.
import { createContext, useCallback, useContext, useMemo, useOptimistic, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

interface ListingNavigation {
  params: URLSearchParams;
  isPending: boolean;
  /** Set (or, with null, remove) query params. Always returns to page 1. */
  update: (changes: Record<string, string | null>) => void;
}

const ListingNavigationContext = createContext<ListingNavigation | null>(null);

export function ListingNavigationProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const current = useSearchParams().toString();
  const [isPending, startTransition] = useTransition();
  const [query, setQuery] = useOptimistic(current);

  const update = useCallback(
    (changes: Record<string, string | null>) => {
      const next = new URLSearchParams(query);
      for (const [key, value] of Object.entries(changes)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      next.delete("page");
      const nextQuery = next.toString();
      startTransition(() => {
        setQuery(nextQuery);
        router.push(nextQuery ? `/products?${nextQuery}` : "/products", { scroll: false });
      });
    },
    [query, router, setQuery]
  );

  const value = useMemo(
    () => ({ params: new URLSearchParams(query), isPending, update }),
    [query, isPending, update]
  );
  return <ListingNavigationContext.Provider value={value}>{children}</ListingNavigationContext.Provider>;
}

export function useListingNavigation(): ListingNavigation {
  const value = useContext(ListingNavigationContext);
  if (!value) throw new Error("useListingNavigation needs a ListingNavigationProvider above it.");
  return value;
}

/** Wraps the results: dimmed while they no longer match the chosen filters. */
export function ListingResults({ children }: { children: React.ReactNode }) {
  const { isPending } = useListingNavigation();
  return (
    <div aria-busy={isPending} className="relative">
      {isPending ? (
        <div role="status" aria-label="Loading products" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:gap-4 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => <div key={i} className="aspect-[3/4] animate-pulse rounded-xl bg-muted" />)}
        </div>
      ) : children}
    </div>
  );
}
