import * as React from "react"
import { cn } from "@/lib/utils"

const TONE_COLOR = {
  default: "var(--chart-1)",
  good: "var(--success)",
  bad: "var(--destructive)",
  neutral: "var(--muted-foreground)",
} as const

/**
 * A tiny trend line with a faint area under it, drawn with plain SVG (no chart library).
 * It wipes in from the left once; reduced motion shows it straight away.
 * Fewer than two points, or a flat line of zeros, renders an empty strip of the same height.
 */
function Sparkline({
  data,
  tone = "default",
  className,
  animate = true,
}: {
  data: number[]
  tone?: keyof typeof TONE_COLOR
  className?: string
  animate?: boolean
}) {
  const color = TONE_COLOR[tone]
  const usable = data.length >= 2 && data.some((v) => v !== 0)
  if (!usable) return <div aria-hidden className={cn("h-[34px] w-full", className)} />

  const max = Math.max(...data)
  const min = Math.min(...data)
  const span = max - min || 1
  const points = data.map((v, i) => [(i / (data.length - 1)) * 100, 30 - ((v - min) / span) * 26] as const)
  const line = points.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(2)},${y.toFixed(2)}`).join("")

  return (
    <svg
      data-slot="sparkline"
      viewBox="0 0 100 32"
      preserveAspectRatio="none"
      aria-hidden
      className={cn("block h-[34px] w-full overflow-visible", animate && "animate-wipe", className)}
    >
      <path d={`${line}L100,32L0,32Z`} fill={color} opacity={0.1} />
      <path
        d={line}
        fill="none"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

export { Sparkline }
