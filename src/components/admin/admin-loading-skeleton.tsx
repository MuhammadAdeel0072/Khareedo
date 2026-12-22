import { Skeleton } from "@/components/ui/skeleton";

/** Per-page admin loading skeleton: table pages, form pages and card
 * pages each get a shape close to their real layout. */
export function AdminLoadingSkeleton({
  variant = "table",
  label = "Loading admin page",
}: {
  variant?: "table" | "form" | "cards";
  label?: string;
}) {
  return (
    <div className="p-4 sm:p-6" aria-label={label} aria-busy="true">
      <Skeleton className="h-7 w-44 rounded-lg" />
      <Skeleton className="mt-2 h-4 w-72 max-w-full rounded-lg" />
      {variant === "cards" && (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-20 rounded-xl" />
          ))}
        </div>
      )}
      {variant === "form" ? (
        <div className="mt-6 grid gap-5 lg:grid-cols-2">
          <Skeleton className="h-72 rounded-xl" />
          <Skeleton className="h-72 rounded-xl" />
        </div>
      ) : (
        <Skeleton className="mt-6 h-80 rounded-xl" />
      )}
    </div>
  );
}
