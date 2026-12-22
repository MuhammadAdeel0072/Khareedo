"use client";

// Search box — submits to /products?q= (FR-09).
import { useEffect, useRef, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Loader2, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { fieldValue } from "@/lib/form-values";

export function SearchBar({ className }: { className?: string }) {
  const router = useRouter();
  // On the listing the box shows the search the results belong to, also after
  // a reload or Back. Elsewhere it keeps whatever was typed.
  const onListing = usePathname() === "/products";
  const searchParams = useSearchParams();
  const activeQuery = onListing ? (searchParams.get("q") ?? "") : null;
  const input = useRef<HTMLInputElement>(null);
  const syncedQuery = useRef(activeQuery);
  useEffect(() => {
    // Not on first render: the box may already hold text typed while loading.
    if (syncedQuery.current === activeQuery) return;
    syncedQuery.current = activeQuery;
    if (activeQuery !== null && input.current) input.current.value = activeQuery;
  }, [activeQuery]);
  // The button never showed a pending state (Phase 3, chunk 12
  // follow-up B): setPending(true) was immediately followed by
  // setPending(false) in the same synchronous handler, so the state
  // never rendered. A transition keeps `isPending` true until the
  // navigation actually completes.
  const [isPending, startTransition] = useTransition();

  return (
    <form
      role="search"
      // Submitting works as a plain GET before JavaScript has loaded.
      action="/products"
      className={`relative flex min-w-0 w-full ${className ?? ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        const q = fieldValue(e.currentTarget, "q").trim();
        startTransition(() => {
          router.push(q ? `/products?q=${encodeURIComponent(q)}` : "/products");
        });
      }}
    >
      <Search
        className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <Input
        type="search"
        name="q"
        ref={input}
        defaultValue={activeQuery ?? ""}
        placeholder="Search watches, earbuds, bags, perfumes..."
        aria-label="Search products"
        className="h-11 min-w-0 flex-1 rounded-l-md rounded-r-none border-r-0 pl-10 text-sm"
      />
      <Button
        type="submit"
        // Not disabled while loading: a newer search simply replaces the
        // pending one, and a disabled button made the search look broken.
        aria-busy={isPending}
        className="h-11 shrink-0 rounded-l-none rounded-r-md px-4 sm:px-5"
        aria-label="Search"
      >
        {isPending ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          <Search className="h-4 w-4" aria-hidden="true" />
        )}
      </Button>
    </form>
  );
}
