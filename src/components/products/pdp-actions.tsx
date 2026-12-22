"use client";

// PDP purchase panel — quantity selector + Add to Cart / Buy Now.
// In-flow panel under the price on every screen size. Below lg a sticky bottom bar
// takes over whenever that panel's buttons are scrolled out of view.
import { useEffect, useRef, useState } from "react";
import { AddToCartButton, BuyNowButton } from "@/components/cart/add-to-cart-button";
import { QuantitySelector } from "@/components/products/product-gallery";
import { formatPKR } from "@/lib/utils";
import type { VariantDetail } from "@/services/variants.service";

export function PdpActions({
  productId,
  stock,
  price,
  variants = [],
}: {
  productId: string;
  /** Total stock across all rows (product-level + variants) — the ceiling
   *  for a variant-less product. */
  stock: number;
  price: number;
  /** Active variants, in display order (Chunk 8 — D12). Empty = no variants. */
  variants?: VariantDetail[];
}) {
  const [qty, setQty] = useState(1);
  // Default to the first variant with stock, else the first variant: a
  // variant product always buys ONE variant, never "the product" — the
  // product-level row is only stock for variant-less products.
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    if (variants.length === 0) return null;
    return variants.find((v) => v.stock > 0)?.id ?? variants[0].id;
  });
  const selected = variants.find((v) => v.id === selectedId) ?? null;
  // Effective price/stock follow the SELECTED variant: its absolute override
  // replaces the product price, its own row is the stock. Server-side
  // re-validates both at add-to-cart time; this is display only.
  const effectivePrice = selected ? (selected.priceOverride ?? price) : price;
  const effectiveStock = selected ? selected.stock : stock;
  const purchaseActionsRef = useRef<HTMLDivElement>(null);
  // Below lg a bottom bar repeats the two buttons whenever the in-flow pair is
  // not fully in view. It starts visible, so a phone always shows the actions:
  // before hydration, without IntersectionObserver, and at any scroll position.
  const [actionsInView, setActionsInView] = useState(false);
  // Phase 3, M-14: the stepper ceiling is the cart API cap (20), never above
  // available stock — the old hardcoded 10 stopped customers adding 11–20
  // units the API would have accepted. For a variant product the ceiling is
  // the SELECTED variant's stock, not the product total.
  const max = Math.max(1, Math.min(effectiveStock, 20));
  const inStock = effectiveStock > 0;

  // Clamp the quantity when the selected variant changes to one with less
  // stock. Done in the click handler (not an effect): setState inside an
  // effect body is a lint error in this codebase.
  function selectVariant(v: VariantDetail) {
    setSelectedId(v.id);
    setQty((q) => Math.min(q, Math.max(1, Math.min(v.stock, 20))));
  }

  useEffect(() => {
    const actions = purchaseActionsRef.current;
    if (!actions || !("IntersectionObserver" in window)) return;

    const observer = new IntersectionObserver(
      ([entry]) => setActionsInView(entry.isIntersecting),
      // Fully visible between the sticky header and the bottom bar.
      { threshold: 1, rootMargin: "-180px 0px -80px 0px" }
    );
    observer.observe(actions);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <div className="mt-5">
        {variants.length > 0 && (
          <div className="mb-4">
            <p className="mb-2 text-sm font-medium text-muted-foreground" id="variant-label">
              Select variant{selected ? `: ${selected.label}` : ""}
            </p>
            <div className="flex flex-wrap gap-2" role="group" aria-labelledby="variant-label">
              {variants.map((v) => {
                const isSelected = v.id === selectedId;
                const outOfStock = v.stock <= 0;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => selectVariant(v)}
                    disabled={outOfStock}
                    aria-pressed={isSelected}
                    className={`rounded-lg border px-3 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
                      isSelected
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-muted-foreground/30 hover:border-muted-foreground/60"
                    }`}
                  >
                    {v.label}
                    {outOfStock ? " — Out of stock" : ""}
                  </button>
                );
              })}
            </div>
            {selected && (
              <p className="mt-2 text-sm text-muted-foreground">
                {formatPKR(effectivePrice)}
                {selected.priceOverride !== null && selected.priceOverride !== price
                  ? ` (was ${formatPKR(price)})`
                  : ""}
                {" · "}
                {selected.stock > 0 ? `${selected.stock} in stock` : "Out of stock"}
              </p>
            )}
          </div>
        )}
        {!inStock && (
          <p className="mb-3 text-sm font-medium text-destructive" role="status">
            This item is currently out of stock — check back soon.
          </p>
        )}
        {inStock && (
          <div className="flex items-center gap-3">
            <span className="text-sm font-medium text-muted-foreground">Quantity</span>
            <QuantitySelector value={qty} onChange={setQty} max={max} />
          </div>
        )}
        <div ref={purchaseActionsRef} className={`mt-4 grid gap-2.5 ${inStock ? "grid-cols-2" : ""}`}>
          <AddToCartButton
            productId={productId}
            stock={effectiveStock}
            quantity={qty}
            variantId={selected?.id}
            size="lg"
            className="h-12 text-base"
          />
          {inStock && (
            <BuyNowButton
              productId={productId}
              stock={effectiveStock}
              quantity={qty}
              variantId={selected?.id}
              size="lg"
              className="h-12 text-base"
            />
          )}
        </div>
        {inStock && <p className="mt-2 text-xs text-muted-foreground">Buy Now adds this item to your existing cart and takes you to checkout.</p>}
      </div>

      {!actionsInView && (
        <div
          data-purchase-bar
          className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/90 lg:hidden"
        >
          <div className="container-khd flex items-center gap-2.5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
            <div className="min-w-0 shrink-0 leading-tight">
              <p className="text-[11px] text-muted-foreground">
                {inStock ? `Qty ${qty}` : "Unavailable"}
              </p>
              <p className="text-sm font-extrabold text-primary min-[360px]:text-base">
                {formatPKR(effectivePrice * qty)}
              </p>
              {selected && (
                <p className="max-w-20 truncate text-[11px] text-muted-foreground">{selected.label}</p>
              )}
            </div>
            <AddToCartButton
              productId={productId}
              stock={effectiveStock}
              quantity={qty}
              variantId={selected?.id}
              className="h-11 min-w-0 flex-1 px-2 text-xs min-[360px]:text-sm"
              showIcon={false}
            />
            {inStock && (
              <BuyNowButton
                productId={productId}
                stock={effectiveStock}
                quantity={qty}
                variantId={selected?.id}
                className="h-11 min-w-0 flex-1 gap-1 px-2 text-xs min-[360px]:text-sm"
              />
            )}
          </div>
        </div>
      )}
    </>
  );
}
