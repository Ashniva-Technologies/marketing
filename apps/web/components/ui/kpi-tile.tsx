import * as React from "react"
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react"
import { cn } from "@/lib/utils"
import { Skeleton } from "@/components/ui/skeleton"
import { Sparkline } from "@/components/ui/sparkline"

type Tone = "good" | "bad" | "neutral"

/**
 * A small change pill: arrow + text, tinted green/red/grey. The arrow follows `direction`;
 * the colour follows `tone` (a drop in cost is "good" even though the arrow points down).
 */
function DeltaPill({
  direction,
  tone = "neutral",
  className,
  children,
}: {
  direction: "up" | "down" | "flat"
  tone?: Tone
  className?: string
  children: React.ReactNode
}) {
  const Icon = direction === "up" ? ArrowUpRight : direction === "down" ? ArrowDownRight : Minus
  return (
    <span
      data-slot="delta-pill"
      data-tone={tone}
      className={cn(
        "inline-flex h-[22px] shrink-0 items-center gap-0.5 rounded-full pr-[7px] pl-[5px] text-xs font-bold tabular",
        tone === "good" && "bg-success-soft text-success",
        tone === "bad" && "bg-destructive-soft text-destructive",
        tone === "neutral" && "bg-neutral-soft text-muted-foreground",
        className
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {children}
    </span>
  )
}

/**
 * A KPI tile: label and change pill on top, the big number, a muted footnote and an
 * optional sparkline. Purely presentational; pass already formatted values
 * (wrap `value` in <AnimatedNumber> for a count-up).
 */
function KpiTile({
  label,
  value,
  delta,
  footnote,
  spark,
  sparkTone,
  lift = true,
  className,
  style,
  ...props
}: Omit<React.ComponentProps<"article">, "children"> & {
  label: React.ReactNode
  value: React.ReactNode
  delta?: React.ReactNode
  footnote?: React.ReactNode
  spark?: number[]
  sparkTone?: React.ComponentProps<typeof Sparkline>["tone"]
  lift?: boolean
}) {
  return (
    <article
      data-slot="kpi-tile"
      className={cn("surface-card grid min-w-0 content-start gap-1 overflow-hidden px-4 pt-4 pb-2.5", lift && "lift", className)}
      style={style}
      {...props}
    >
      <div className="flex items-center justify-between gap-2 text-[0.8125rem] font-semibold text-muted-foreground">
        <span className="min-w-0 truncate">{label}</span>
        {delta}
      </div>
      <div className="type-kpi truncate">{value}</div>
      {footnote != null && <div className="truncate text-[0.8125rem] text-muted-foreground">{footnote}</div>}
      {spark && <Sparkline data={spark} tone={sparkTone} className="mt-1" />}
    </article>
  )
}

function KpiTileSkeleton({ className, spark = true }: { className?: string; spark?: boolean }) {
  return (
    <div data-slot="kpi-tile-skeleton" aria-hidden className={cn("surface-card grid gap-2 px-4 pt-4 pb-3", className)}>
      <div className="flex justify-between">
        <Skeleton className="h-3.5 w-20" />
        <Skeleton className="h-[22px] w-12 rounded-full" />
      </div>
      <Skeleton className="h-7 w-28" />
      <Skeleton className="h-3 w-32" />
      {spark && <Skeleton className="mt-1 h-[34px] w-full" />}
    </div>
  )
}

export { DeltaPill, KpiTile, KpiTileSkeleton }
