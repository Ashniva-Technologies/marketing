import { AlertTriangle, RefreshCw, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** Centered empty state: a soft tinted orb, a short title, one line of help and an action. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  tone = "default",
  className,
}: {
  icon: LucideIcon;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  /** "danger" tints the orb red (used by ErrorState). */
  tone?: "default" | "danger";
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-2 px-5 py-10 text-center animate-rise sm:py-12", className)}>
      <div
        className={cn(
          "mb-1.5 flex size-[52px] items-center justify-center rounded-2xl shadow-soft-1",
          tone === "danger" ? "bg-destructive-soft text-destructive" : "bg-primary-soft text-primary-ink",
        )}
      >
        <Icon className="size-[22px]" aria-hidden />
      </div>
      <h3 className="text-base font-bold tracking-[-0.01em]">{title}</h3>
      {description && <p className="max-w-[340px] text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-2 flex flex-wrap items-center justify-center gap-2">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry, className }: { message: string; onRetry?: () => void; className?: string }) {
  return (
    <EmptyState
      className={className}
      icon={AlertTriangle}
      tone="danger"
      title="We couldn't load this"
      description={message}
      action={
        onRetry && (
          <Button variant="outline" onClick={onRetry}>
            <RefreshCw /> Try again
          </Button>
        )
      }
    />
  );
}

/**
 * Loading placeholder shaped like the content it stands in for, so nothing jumps when data
 * arrives. `variant="table"` draws header + rows, `"cards"` a grid of tiles, `"lines"` text lines.
 */
export function LoadingState({
  variant = "lines",
  rows = 4,
  className,
  label = "Loading",
}: {
  variant?: "table" | "cards" | "lines";
  rows?: number;
  className?: string;
  label?: string;
}) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className={cn("w-full", className)}>
      {variant === "table" ? (
        <div className="divide-y">
          {Array.from({ length: rows }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 px-3.5 py-3">
              <Skeleton className="size-[30px] shrink-0 rounded-[9px]" />
              <Skeleton className="h-3 max-w-[60%]" style={{ width: `${40 + ((i * 13) % 25)}%` }} />
              <Skeleton className="ml-auto h-[22px] w-16 rounded-full" />
              <Skeleton className="hidden h-3 w-20 sm:block" />
            </div>
          ))}
        </div>
      ) : variant === "cards" ? (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,190px),1fr))] gap-3.5">
          {Array.from({ length: rows }).map((_, i) => (
            <div key={i} className="surface-card grid gap-2 p-4">
              <Skeleton className="h-3.5 w-20" />
              <Skeleton className="h-7 w-28" />
              <Skeleton className="h-3 w-32" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid gap-3 p-1">
          {Array.from({ length: rows }).map((_, i) => (
            <Skeleton key={i} className="h-3.5" style={{ width: `${92 - ((i * 17) % 40)}%` }} />
          ))}
        </div>
      )}
      <span className="sr-only">{label}…</span>
    </div>
  );
}
