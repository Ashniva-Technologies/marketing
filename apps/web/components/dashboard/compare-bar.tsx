"use client";

import { PLATFORM_INFO, type Platform } from "@ashniva/shared";
import { longDate } from "@/lib/format";
import { COMPARE_LABELS, useCompare, useDateRange, useDateRangeStore, type CompareChoice, type RangePreset } from "@/lib/date-range";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

const QUICK: { key: Exclude<RangePreset, "custom">; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "this_week", label: "This week" },
  { key: "last_week", label: "Last week" },
  { key: "mtd", label: "This month" },
  { key: "last_month", label: "Last month" },
  { key: "ytd", label: "This year" },
];

const range = (r: { from: string; to: string }) => (r.from === r.to ? longDate(r.from) : `${longDate(r.from)} – ${longDate(r.to)}`);

/** One-tap periods, and what they are compared with. */
export function CompareBar({
  platforms,
  platform,
  onPlatformChange,
}: {
  /** Platforms the workspace has accounts on; the filter shows only when there is more than one. */
  platforms?: Platform[];
  platform?: Platform;
  onPlatformChange?: (platform: Platform | undefined) => void;
}) {
  const current = useDateRange();
  const setPreset = useDateRangeStore((s) => s.setPreset);
  const { choice, range: against, setCompare } = useCompare();
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick periods">
        {QUICK.map((q) => (
          <button
            key={q.key}
            type="button"
            aria-pressed={current.preset === q.key}
            onClick={() => setPreset(q.key)}
            className={cn(
              "min-h-8 rounded-full border px-3 py-1 text-sm font-medium transition-colors hover:bg-card hover:shadow-soft-1",
              current.preset === q.key ? "border-primary/30 bg-primary-soft font-bold text-primary-ink" : "bg-card/60 text-muted-foreground",
            )}
          >
            {q.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {platforms && platforms.length > 1 && onPlatformChange && (
          <>
            <span className="font-semibold text-muted-foreground">Platform</span>
            <Select value={platform ?? "ALL"} onValueChange={(v) => onPlatformChange(v === "ALL" ? undefined : (v as Platform))}>
              <SelectTrigger className="w-44" aria-label="Platform">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All platforms</SelectItem>
                {platforms.map((p) => (
                  <SelectItem key={p} value={p}>
                    {PLATFORM_INFO[p].name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        )}
        <span className="font-semibold text-muted-foreground">Compare with</span>
        <Select value={choice} onValueChange={(v) => setCompare(v as CompareChoice)}>
          <SelectTrigger className="w-52" aria-label="Compare with">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(COMPARE_LABELS) as CompareChoice[]).map((k) => (
              <SelectItem key={k} value={k}>
                {COMPARE_LABELS[k]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {choice !== "none" && <span className="text-muted-foreground">{range(against)}</span>}
      </div>
    </div>
  );
}
