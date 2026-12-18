import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/** Titled settings block with an optional footer bar for the save action. */
export function SettingsCard({
  title,
  description,
  footer,
  tone = "default",
  className,
  children,
}: {
  title: string;
  description?: React.ReactNode;
  footer?: React.ReactNode;
  /** "danger" gives the card a red hairline, a red title and a red-tinted footer (e.g. Delete organization). */
  tone?: "default" | "danger";
  className?: string;
  children: React.ReactNode;
}) {
  const danger = tone === "danger";
  return (
    <Card className={cn("gap-5", danger && "border-destructive/35", className)}>
      <CardHeader>
        <CardTitle className={cn(danger && "text-destructive")}>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>{children}</CardContent>
      {footer && <CardFooter className={cn("flex-wrap justify-end gap-2.5", danger && "bg-destructive-soft/60")}>{footer}</CardFooter>}
    </Card>
  );
}
