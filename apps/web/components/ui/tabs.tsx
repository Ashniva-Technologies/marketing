"use client"

import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"
import { Tabs as TabsPrimitive } from "radix-ui"

function Tabs({
  className,
  orientation = "horizontal",
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      data-orientation={orientation}
      className={cn(
        "group/tabs flex gap-2 data-horizontal:flex-col",
        className
      )}
      {...props}
    />
  )
}

/* Segmented tabs: a sunken tray with a raised pill that slides to the active tab. */
const tabsListVariants = cva(
  "group/tabs-list relative isolate inline-flex w-fit max-w-full items-center justify-center text-muted-foreground group-data-horizontal/tabs:h-10 group-data-vertical/tabs:h-fit group-data-vertical/tabs:flex-col data-[variant=line]:rounded-none",
  {
    variants: {
      variant: {
        default: "gap-0.5 rounded-[13px] border border-border bg-muted p-1",
        line: "gap-1 bg-transparent",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function TabsList({
  className,
  variant = "default",
  children,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> &
  VariantProps<typeof tabsListVariants>) {
  const ref = React.useRef<HTMLDivElement>(null)
  const pillRef = React.useRef<HTMLSpanElement>(null)
  const [ready, setReady] = React.useState(false)

  // Moves the pill under the active tab; re-measures when the tab or the layout changes.
  React.useLayoutEffect(() => {
    const list = ref.current
    const pill = pillRef.current
    if (!list || !pill || variant !== "default") return
    if (list.closest("[data-orientation=vertical]")) return
    let first = true
    const place = () => {
      const active = list.querySelector<HTMLElement>('[data-slot=tabs-trigger][data-state="active"]')
      if (!active) {
        pill.style.opacity = "0"
        return
      }
      pill.style.opacity = "1"
      pill.style.width = `${active.offsetWidth}px`
      pill.style.transform = `translateX(${active.offsetLeft}px)`
      if (first) {
        first = false
        setReady(true)
      }
    }
    place()
    const mo = new MutationObserver(place)
    mo.observe(list, { attributes: true, subtree: true, attributeFilter: ["data-state"] })
    const ro = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(place)
    ro?.observe(list)
    return () => {
      mo.disconnect()
      ro?.disconnect()
    }
  }, [variant])

  return (
    <TabsPrimitive.List
      ref={ref}
      data-slot="tabs-list"
      data-variant={variant}
      data-pill={ready || undefined}
      className={cn(tabsListVariants({ variant }), className)}
      {...props}
    >
      {variant === "default" && (
        <span
          ref={pillRef}
          aria-hidden
          data-slot="tabs-pill"
          className={cn(
            "pointer-events-none absolute top-1 bottom-1 left-0 -z-10 rounded-[9px] bg-card opacity-0 shadow-soft-1 dark:bg-[color-mix(in_oklch,var(--card)_70%,var(--primary-soft))]",
            ready && "transition-[transform,width] duration-[420ms] ease-spring"
          )}
        />
      )}
      {children}
    </TabsPrimitive.List>
  )
}

function TabsTrigger({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        "relative inline-flex h-full flex-1 items-center justify-center gap-1.5 rounded-[9px] border border-transparent px-3 py-0.5 text-[0.8125rem] font-semibold whitespace-nowrap text-muted-foreground transition-[color,background-color,box-shadow] duration-200 ease-soft group-data-vertical/tabs:w-full group-data-vertical/tabs:justify-start hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/45 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        "data-active:text-foreground",
        // Before the sliding pill is measured (and in vertical lists) the active tab draws its own pill.
        "group-data-[variant=default]/tabs-list:data-active:bg-card group-data-[variant=default]/tabs-list:data-active:shadow-soft-1 group-data-pill/tabs-list:data-active:bg-transparent! group-data-pill/tabs-list:data-active:shadow-none!",
        "group-data-[variant=line]/tabs-list:bg-transparent group-data-[variant=line]/tabs-list:data-active:bg-transparent group-data-[variant=line]/tabs-list:data-active:text-primary-ink",
        "after:absolute after:rounded-full after:bg-primary after:opacity-0 after:transition-opacity group-data-horizontal/tabs:after:inset-x-1 group-data-horizontal/tabs:after:bottom-[-5px] group-data-horizontal/tabs:after:h-0.5 group-data-vertical/tabs:after:inset-y-1 group-data-vertical/tabs:after:-right-1 group-data-vertical/tabs:after:w-0.5 group-data-[variant=line]/tabs-list:data-active:after:opacity-100",
        className
      )}
      {...props}
    />
  )
}

function TabsContent({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn("flex-1 text-sm outline-none data-[state=active]:animate-in data-[state=active]:fade-in-0 data-[state=active]:duration-200", className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent, tabsListVariants }
