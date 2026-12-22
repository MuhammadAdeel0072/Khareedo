"use client";

// Listing sidebar filters — category, brand, price, availability (FR-10). URL-param driven.
import { useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { useListingNavigation } from "@/components/products/listing-navigation";
import { formatPKR } from "@/lib/utils";

export interface FilterCategory {
  name: string;
  slug: string;
  productCount: number;
}

const PRICE_MIN = 0;
/** Fallback cap when the page does not supply the data-driven catalogue max. */
const DEFAULT_PRICE_MAX = 50000;

export function ProductFilters({
  categories,
  brands = [],
  maxPrice = DEFAULT_PRICE_MAX,
  totalResults,
}: {
  categories: FilterCategory[];
  brands?: string[];
  maxPrice?: number;
  totalResults: number;
}) {
  const { params, update } = useListingNavigation();

  const activeCategory = params.get("category") ?? "";
  const activeBrand = params.get("brand") ?? "";
  const activeMin = params.get("min") ?? String(PRICE_MIN);
  const activeMax = params.get("max") ?? String(maxPrice);
  const inStockOnly = params.get("instock") === "1";

  const activeRange: [number, number] = [
    Math.min(Number(activeMin) || PRICE_MIN, maxPrice),
    Math.min(Number(activeMax) || maxPrice, maxPrice),
  ];
  const [priceRange, setPriceRange] = useState(activeRange);
  // The slider holds an unapplied draft, but must follow the URL when that
  // changes (Clear, Back, a category link) or it shows a filter that is off.
  const rangeKey = activeRange.join("-");
  const [syncedRange, setSyncedRange] = useState(rangeKey);
  if (syncedRange !== rangeKey) {
    setSyncedRange(rangeKey);
    setPriceRange(activeRange);
  }

  const applyPrice = () => {
    update({
      min: priceRange[0] > PRICE_MIN ? String(priceRange[0]) : null,
      max: priceRange[1] < maxPrice ? String(priceRange[1]) : null,
    });
  };

  // A filter counts as active only when it actually narrows the listing.
  // (The min/max params default to the full range, so comparing them
  // against null was always true and "Clear all filters" never hid.)
  const hasFilters =
    activeCategory !== "" ||
    activeBrand !== "" ||
    inStockOnly ||
    Number(activeMin) > PRICE_MIN ||
    Number(activeMax) < maxPrice;

  return (
    <aside aria-label="Product filters" className="space-y-5">
      {hasFilters && (
        <Button
          variant="ghost"
          size="sm"
          className="text-primary"
          // The search and sort order are not filters, so they stay.
          onClick={() => update({ category: null, brand: null, min: null, max: null, instock: null })}
        >
          Clear all filters
        </Button>
      )}

      <section className="rounded-xl border p-4">
        <h3 className="mb-3 text-sm font-bold">Categories</h3>
        <ul className="space-y-2.5">
          {categories.map((c) => (
            <li key={c.slug}>
              <Label
                className="flex cursor-pointer items-center justify-between gap-2 text-sm font-normal"
              >
                <span className="flex items-center gap-2">
                  <Checkbox
                    checked={activeCategory === c.slug}
                    onCheckedChange={(checked) => update({ category: checked ? c.slug : null })}
                  />
                  <span className={activeCategory === c.slug ? "font-semibold text-primary" : ""}>
                    {c.name}
                  </span>
                </span>
                <span className="text-xs text-muted-foreground">({c.productCount})</span>
              </Label>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-xl border p-4">
        <h3 className="mb-3 text-sm font-bold">Price Range</h3>
        <Slider
          min={PRICE_MIN}
          max={maxPrice}
          step={500}
          value={priceRange}
          onValueChange={(v) => setPriceRange(v as [number, number])}
          aria-label="Price range"
          className="mb-3"
        />
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>{formatPKR(priceRange[0])}</span>
          <span>to</span>
          <span>{priceRange[1] >= maxPrice ? `${formatPKR(maxPrice)}+` : formatPKR(priceRange[1])}</span>
        </div>
        <Button size="sm" className="mt-3 w-full" onClick={applyPrice}>
          Apply Price
        </Button>
      </section>

      {brands.length > 0 && (
        <section className="rounded-xl border p-4">
          <h3 className="mb-3 text-sm font-bold">Brands</h3>
          <ul className="space-y-2.5">
            {brands.map((brand) => (
              <li key={brand}>
                <Label
                  className="flex cursor-pointer items-center gap-2 text-sm font-normal"
                >
                  <Checkbox
                    checked={activeBrand === brand}
                    onCheckedChange={(checked) => update({ brand: checked ? brand : null })}
                  />
                  <span className={activeBrand === brand ? "font-semibold text-primary" : ""}>
                    {brand}
                  </span>
                </Label>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="rounded-xl border p-4">
        <Label className="flex cursor-pointer items-center gap-2 text-sm font-normal">
          <Checkbox
            checked={inStockOnly}
            onCheckedChange={(checked) => update({ instock: checked ? "1" : null })}
          />
          In stock only
        </Label>
      </section>

      <p className="text-center text-xs text-muted-foreground">
        {totalResults} product{totalResults === 1 ? "" : "s"} found
      </p>
    </aside>
  );
}
