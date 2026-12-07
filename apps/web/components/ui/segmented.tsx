"use client"

import * as React from "react"
import { cn } from "@/lib/utils"

/**
 * A segmented tray with a raised pill that slides to the active option. It wraps whatever
 * controls the screen already uses (ToggleGroup items, aria-pressed buttons, radios) and
 * finds the active one by `data-state="on"`, `aria-pressed="true"` or `aria-checked="true"`,
 * so semantics stay with the caller. Give each option `segmentedItemClass`.
 */
function Segmented({ className, children, ...props }: React.ComponentProps<"div">) {
  const ref = React.useRef<HTMLDivElement>(null)
  const pillRef = React.useRef<HTMLSpanElement>(null)

  React.useLayoutEffect(() => {
    const tray = ref.current
    const pill = pillRef.current
    if (!tray || !pill) return
    let first = true
    const place = () => {
      const active = tray.querySelector<HTMLElement>('[data-state="on"],[aria-pressed="true"],[aria-checked="true"]')
      if (!active) {
        pill.style.opacity = "0"
        return
      }
      const box = active.getBoundingClientRect()
      const host = tray.getBoundingClientRect()
      pill.style.opacity = "1"
      pill.style.width = `${box.width}px`
      pill.style.transform = `translateX(${box.left - host.left + tray.scrollLeft - tray.clientLeft}px)`
      if (first) {
        first = false
        // Skip the slide on the first placement; animate later moves only.
        requestAnimationFrame(() => pill.setAttribute("data-ready", ""))
      }
    }
    place()
    const mo = new MutationObserver(place)
    mo.observe(tray, { attributes: true, subtree: true, attributeFilter: ["data-state", "aria-pressed", "aria-checked"] })
    const ro = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(place)
    ro?.observe(tray)
    return () => {
      mo.disconnect()
      ro?.disconnect()
    }
  }, [])

  return (
    <div className="max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <div
        ref={ref}
        data-slot="segmented"
        className={cn(
          "relative isolate inline-flex items-center gap-0.5 rounded-[13px] border bg-sunken p-1",
          className
        )}
        {...props}
      >
        <span
          ref={pillRef}
          aria-hidden
          className="absolute top-1 bottom-1 left-0 -z-10 rounded-[9px] bg-card opacity-0 shadow-soft-1 data-ready:transition-[transform,width] data-ready:duration-(--dur-spring) data-ready:ease-spring dark:bg-[color-mix(in_oklch,var(--card)_80%,white)]"
        />
        {children}
      </div>
    </div>
  )
}

/** Class for each option inside a Segmented tray. */
const segmentedItemClass =
  "relative inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[9px] border-0 bg-transparent px-3.5 text-[0.8125rem] font-semibold whitespace-nowrap text-muted-foreground shadow-none transition-colors duration-200 outline-none hover:bg-transparent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/45 disabled:pointer-events-none disabled:opacity-50 data-[state=on]:bg-transparent data-[state=on]:text-foreground aria-pressed:text-foreground aria-checked:text-foreground"

export { Segmented, segmentedItemClass }
