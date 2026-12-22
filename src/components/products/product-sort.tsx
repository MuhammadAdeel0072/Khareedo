"use client";

// Sort dropdown (FR-11) — URL-param driven.
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useListingNavigation } from "@/components/products/listing-navigation";

const SORTS = [
  { value: "featured", label: "Featured" },
  { value: "newest", label: "Newest First" },
  { value: "price-asc", label: "Price: Low to High" },
  { value: "price-desc", label: "Price: High to Low" },
  { value: "rating", label: "Top Rated" },
];

export function ProductSort() {
  const { params, update } = useListingNavigation();
  const requested = params.get("sort");
  const value = SORTS.some((s) => s.value === requested) ? requested! : "featured";

  return (
    <div className="flex items-center gap-2 text-sm">
      <span className="hidden text-muted-foreground sm:inline">Sort by:</span>
      <Select
        value={value}
        onValueChange={(v) => update({ sort: v === "featured" ? null : v })}
      >
        <SelectTrigger className="h-10 w-[128px] sm:w-44" aria-label="Sort products">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {SORTS.map((s) => (
            <SelectItem key={s.value} value={s.value}>
              {s.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
