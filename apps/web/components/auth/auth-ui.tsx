import { AlertCircle, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** Title + one muted line at the top of an auth form (28/800 per the Soft UI login). */
export function AuthHeading({ title, children, className }: { title: React.ReactNode; children?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("mb-7 space-y-1.5 animate-rise", className)}>
      <h1 className="text-[1.75rem] leading-tight font-extrabold tracking-[-0.02em]">{title}</h1>
      {children && <p className="text-[0.9375rem] text-muted-foreground">{children}</p>}
    </div>
  );
}

/** Inline error banner for a whole form (server errors, expired session, missing token). */
export function AuthAlert({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      role="alert"
      className={cn(
        "flex items-start gap-2.5 rounded-lg border border-destructive/25 bg-destructive-soft px-3.5 py-3 text-sm text-destructive animate-rise",
        className,
      )}
    >
      <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Centered result (email sent, verified, link invalid): a soft tinted orb, title and a line of text. */
export function AuthResult({
  icon: Icon,
  tone = "primary",
  title,
  children,
  action,
}: {
  icon: LucideIcon;
  tone?: "primary" | "success" | "danger";
  title: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="text-center animate-rise">
      <div
        className={cn(
          "mx-auto mb-5 flex size-14 items-center justify-center rounded-2xl shadow-soft-1",
          tone === "success" && "bg-success-soft text-success",
          tone === "danger" && "bg-destructive-soft text-destructive",
          tone === "primary" && "bg-primary-soft text-primary-ink",
        )}
      >
        <Icon className="size-6" aria-hidden />
      </div>
      <h1 className="text-[1.75rem] leading-tight font-extrabold tracking-[-0.02em]">{title}</h1>
      {children && <p className="mt-2 text-[0.9375rem] text-muted-foreground">{children}</p>}
      {action && <div className="mt-8">{action}</div>}
    </div>
  );
}
