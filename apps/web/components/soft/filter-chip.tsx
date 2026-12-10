import { cn } from "@/lib/utils";

/**
 * A pill-shaped filter toggle (Soft UI "chip"): card surface at rest, ink fill when active.
 * Pass `count` to show a small number bubble after the label.
 */
export function FilterChip({
  active,
  count,
  className,
  children,
  type = "button",
  ...props
}: React.ComponentProps<"button"> & { active: boolean; count?: React.ReactNode }) {
  return (
    <button
      type={type}
      aria-pressed={active}
      className={cn(
        "inline-flex h-9 shrink-0 items-center gap-2 rounded-full border px-3.5 text-[0.8125rem] font-semibold shadow-soft-1 outline-none",
        "transition-[translate,background-color,color,border-color,box-shadow] duration-200 ease-soft",
        "focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50",
        active
          ? "border-foreground bg-foreground text-background"
          : "border-border bg-card text-muted-foreground hover:-translate-y-px hover:text-foreground",
        className,
      )}
      {...props}
    >
      {children}
      {count != null && (
        <span
          className={cn(
            "rounded-full px-1.5 py-px text-xs tabular",
            active ? "bg-background/20 text-background" : "bg-sunken text-muted-foreground",
          )}
        >
          {count}
        </span>
      )}
    </button>
  );
}

/** Horizontal row of FilterChips; scrolls sideways on narrow screens instead of widening the page. */
export function FilterChipRow({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn("-mx-1 flex gap-2 overflow-x-auto px-1 py-1 [scrollbar-width:none] sm:flex-wrap sm:overflow-visible", className)}
      {...props}
    />
  );
}
