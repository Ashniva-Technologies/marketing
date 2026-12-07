import * as React from "react"
import { cn } from "@/lib/utils"

/**
 * A titled Soft UI card for a dashboard section: 18px corners, soft shadow, 20px padding,
 * a 17/700 title with a 13px muted line under it, and an optional action on the right.
 *
 * `flush` drops the body padding so a table or list can run edge to edge (the header keeps
 * its padding). `lift` adds the hover lift for clickable cards. `rise` plays the entrance.
 */
function SectionCard({
  title,
  description,
  action,
  flush = false,
  lift = false,
  rise = false,
  as: Comp = "section",
  className,
  headerClassName,
  bodyClassName,
  children,
  ...props
}: Omit<React.HTMLAttributes<HTMLElement>, "title"> & {
  title?: React.ReactNode
  description?: React.ReactNode
  action?: React.ReactNode
  flush?: boolean
  lift?: boolean
  rise?: boolean
  as?: "section" | "div" | "article"
  headerClassName?: string
  bodyClassName?: string
}) {
  const hasHeader = title != null || description != null || action != null
  return (
    <Comp
      data-slot="section-card"
      className={cn("surface-card min-w-0 overflow-hidden", lift && "lift", rise && "animate-rise", className)}
      {...props}
    >
      {hasHeader && (
        <div
          data-slot="section-card-header"
          className={cn(
            "flex flex-wrap items-start justify-between gap-3 p-5",
            flush ? "pb-3" : "pb-0",
            headerClassName
          )}
        >
          <div className="min-w-0">
            {title != null && <h2 className="type-section-title">{title}</h2>}
            {description != null && <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">{description}</p>}
          </div>
          {action != null && <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
        </div>
      )}
      <div
        data-slot="section-card-body"
        className={cn(!flush && (hasHeader ? "p-5 pt-4" : "p-5"), bodyClassName)}
      >
        {children}
      </div>
    </Comp>
  )
}

export { SectionCard }
