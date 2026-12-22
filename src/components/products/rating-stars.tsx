// Star rating display (D-08 — display-only ratings).
import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

export function RatingStars({
  rating,
  reviewCount,
  size = "sm",
  className,
}: {
  rating: number;
  reviewCount?: number;
  size?: "sm" | "md";
  className?: string;
}) {
  const hasReviews = reviewCount === undefined || reviewCount > 0;
  const rounded = hasReviews ? Math.round(rating * 2) / 2 : 0;
  return (
    <div
      className={cn("flex items-center gap-1", className)}
      aria-label={hasReviews ? `Rated ${rating.toFixed(1)} out of 5${reviewCount !== undefined ? ` from ${reviewCount} reviews` : ""}` : "No reviews yet"}
    >
      <div className="flex" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((i) => (
          <Star
            key={i}
            className={cn(
              size === "sm" ? "h-3.5 w-3.5" : "h-4.5 w-4.5",
              i <= rounded
                ? "fill-star text-star"
                : i - 0.5 === rounded
                  ? "fill-star/50 text-star"
                  : "fill-muted text-muted-foreground/30"
            )}
          />
        ))}
      </div>
      <span className={cn("font-medium text-muted-foreground", size === "sm" ? "text-xs" : "text-sm")}>
        {hasReviews ? <>{rating.toFixed(1)}{reviewCount !== undefined && ` (${reviewCount})`}</> : "No reviews yet"}
      </span>
    </div>
  );
}
