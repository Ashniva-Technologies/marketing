import { CONVERSION_STATUS_LABELS, type ConversionStatus } from "@ashniva/shared";
import { Check, Loader2, Minus, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const ICONS = { SENT: Check, QUEUED: Loader2, FAILED: X, SKIPPED: Minus };
const VARIANT = { SENT: "success", QUEUED: "info", FAILED: "destructive", SKIPPED: "secondary" } as const;

/** Soft tinted status pill with an icon, so colour is never the only signal. */
export function ConversionStatusBadge({ status }: { status: ConversionStatus }) {
  const Icon = ICONS[status];
  return (
    // Keyed by status so the badge pops in again when an event moves on.
    <Badge key={status} data-status={status} variant={VARIANT[status]} className="animate-in fade-in-0 zoom-in-90 duration-300">
      <Icon className={cn(status === "QUEUED" && "animate-spin")} strokeWidth={2.5} aria-hidden />
      {CONVERSION_STATUS_LABELS[status]}
    </Badge>
  );
}
