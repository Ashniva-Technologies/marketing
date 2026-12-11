"use client";

import { mediaObjectiveLabel, monthLabel, money, number, PLATFORM_INFO, type PortalMediaPlanDTO } from "@ashniva/shared";
import { useQuery } from "@tanstack/react-query";
import { PaceBar, PacingBadge } from "@/components/media-plan/pacing-ui";
import { SectionCard } from "@/components/ui/section-card";
import { portalApi } from "@/lib/portal-api";

/** This month's media plan, once the agency shares it (Media plan → Share), with spend so far per line. Nothing otherwise. */
export function PortalMediaPlan({ workspaceId }: { workspaceId: string }) {
  const q = useQuery({ queryKey: ["portal", workspaceId, "media-plan"], queryFn: () => portalApi<{ plan: PortalMediaPlanDTO | null }>(`/w/${workspaceId}/media-plan`) });
  const p = q.data?.plan;
  if (!p?.lines.length) return null;
  const c = p.currency;
  return (
    <SectionCard rise flush title={`Media plan · ${monthLabel(p.month)}`} description={`Where the budget goes this month and how spend is pacing (full days to ${p.asOf}). The tick shows where spend should be by now.`}>
      <div className="grid gap-4 border-b px-5 pb-4 sm:grid-cols-3">
        <Stat label="Budget" value={money(p.totals.budget, c)} />
        <Stat label="Spent so far" value={money(p.totals.spent, c)} sub={p.totals.pacePct != null ? `${p.totals.pacePct}% of the expected pace` : undefined} />
        <Stat label="Planned leads" value={p.totals.plannedLeads != null ? number(p.totals.plannedLeads) : "—"} sub={p.totals.plannedCpl != null ? `at ${money(p.totals.plannedCpl, c)} a lead` : undefined} />
      </div>
      <ul className="divide-y">
        {p.lines.map((l, i) => (
          <li key={`${l.label}-${i}`} className="grid gap-2 px-5 py-3 sm:grid-cols-[1.4fr_1fr_auto] sm:items-center">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{l.label}</p>
              <p className="text-xs text-muted-foreground">
                {[l.platform ? PLATFORM_INFO[l.platform].name : null, mediaObjectiveLabel(l.objective), l.plannedLeads != null ? `${number(l.plannedLeads)} leads planned` : null, l.plannedRoas != null ? `${l.plannedRoas}× ROAS planned` : null].filter(Boolean).join(" · ")}
              </p>
            </div>
            <div className="grid gap-1">
              <PaceBar spent={l.spent} expected={l.pacePct && l.pacePct > 0 ? (l.spent * 100) / l.pacePct : 0} budget={l.budget} status={l.status} />
              <p className="text-xs tabular-nums text-muted-foreground">
                {money(l.spent, c)} of {money(l.budget, c)}
              </p>
            </div>
            <PacingBadge status={l.status} />
          </li>
        ))}
      </ul>
      {p.notes && <p className="border-t px-5 py-3 text-sm whitespace-pre-line text-muted-foreground">{p.notes}</p>}
    </SectionCard>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      <p className="text-xl font-bold tabular-nums">{value}</p>
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}
