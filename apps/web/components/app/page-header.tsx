import { cn } from "@/lib/utils";

/**
 * Page title row: a 32/800 title with a muted line under it, actions on the right
 * (they wrap under the title on phones). `children` render above the title, e.g. an eyebrow
 * or a back link. Rises in on mount.
 */
export function PageHeader({
  title,
  description,
  actions,
  className,
  children,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={cn("flex flex-col gap-3.5 animate-rise sm:flex-row sm:flex-wrap sm:items-end sm:justify-between sm:gap-x-5", className)}>
      <div className="min-w-0 space-y-1.5">
        {children}
        <h1 className="type-page-title text-foreground">{title}</h1>
        {description && <p className="text-[0.9375rem] text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2.5">{actions}</div>}
    </div>
  );
}
