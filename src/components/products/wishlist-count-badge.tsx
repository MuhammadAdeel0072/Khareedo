"use client";

// Wishlist count badge — hydrates from server, updates live on
// "wishlist:updated" window events dispatched by wishlist mutations
// (heart toggle, wishlist grid remove), mirroring CartCountBadge.
import { useEffect, useState } from "react";

export function WishlistCountBadge({ initialCount }: { initialCount: number }) {
  const [count, setCount] = useState(initialCount);
  useEffect(() => {
    const onUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{ count?: number; delta?: number }>).detail;
      if (typeof detail?.count === "number") setCount(Math.max(0, detail.count));
      else if (typeof detail?.delta === "number") setCount((c) => Math.max(0, c + detail.delta!));
    };
    window.addEventListener("wishlist:updated", onUpdated);
    return () => window.removeEventListener("wishlist:updated", onUpdated);
  }, []);
  if (count <= 0) return null;
  return (
    <span aria-label={`${count} wishlist items`} aria-live="polite" className="absolute -right-2 -top-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
      {count > 99 ? "99+" : count}
    </span>
  );
}

export function dispatchWishlistUpdated(count?: number, delta?: number) {
  window.dispatchEvent(new CustomEvent("wishlist:updated", { detail: { count, delta } }));
}
