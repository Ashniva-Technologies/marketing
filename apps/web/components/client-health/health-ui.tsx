import { healthLevelLabel, type HealthLevel } from "@ashniva/shared";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const LEVEL_VARIANT: Record<HealthLevel, "success" | "warning" | "destructive"> = { healthy: "success", watch: "warning", at_risk: "destructive" };

/** Healthy / Watch / At risk, with a dot so colour isn't the only signal. */
export function HealthBadge({ level, className }: { level: HealthLevel | null; className?: string }) {
  if (!level) return <Badge variant="secondary" className={className}>No score yet</Badge>;
  return (
    <Badge variant={LEVEL_VARIANT[level]} dot className={className}>
      {healthLevelLabel(level)}
    </Badge>
  );
}

export const levelText = (level: HealthLevel | null) => (level === "healthy" ? "text-success" : level === "watch" ? "text-warning" : level === "at_risk" ? "text-destructive" : "text-muted-foreground");

/** A score as a big number coloured by its level. */
export function ScoreNumber({ score, level, className }: { score: number | null; level: HealthLevel | null; className?: string }) {
  return <span className={cn("tabular font-extrabold", levelText(level), className)}>{score ?? "—"}</span>;
}

/** The 0–10 rating, coloured like NPS groups (9–10 promoter, 7–8 passive, 0–6 detractor). */
export function RatingPill({ score }: { score: number | null }) {
  if (score == null) return <span className="text-muted-foreground">—</span>;
  const variant = score >= 9 ? "success" : score >= 7 ? "secondary" : "destructive";
  return <Badge variant={variant}>{score}/10</Badge>;
}

export const npsText = (nps: number | null) => (nps == null ? "—" : `${nps > 0 ? "+" : ""}${nps}`);
