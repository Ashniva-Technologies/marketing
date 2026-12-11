"use client";

import { HEALTH_LEVELS } from "@ashniva/shared";
import { HeartPulse } from "lucide-react";
import Link from "next/link";
import { Bar, BarChart, CartesianGrid, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts";
import { EmptyState, ErrorState } from "@/components/app/states";
import { ChartContainer, type ChartConfig } from "@/components/ui/chart";
import { KpiTile, KpiTileSkeleton } from "@/components/ui/kpi-tile";
import { SectionCard } from "@/components/ui/section-card";
import { Skeleton } from "@/components/ui/skeleton";
import { Sparkline } from "@/components/ui/sparkline";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useClientHealthOverview } from "@/lib/client-health-queries";
import { HealthBadge, RatingPill, ScoreNumber, npsText } from "./health-ui";

const monthLabel = (m: string) => new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" }).format(new Date(`${m}-01T00:00:00Z`));
const npsConfig = { nps: { label: "NPS", color: "var(--chart-1)" } } satisfies ChartConfig;

/** Every client the member can see, worst first, with the agency's NPS by month. */
export function HealthOverview({ orgId }: { orgId: string }) {
  const q = useClientHealthOverview(orgId);
  if (q.isError) return <ErrorState message={q.error.message} onRetry={() => q.refetch()} />;
  const d = q.data;
  return (
    <div className="space-y-6">
      <section aria-label="Clients by health" className="grid gap-3 sm:grid-cols-4">
        {!d ? (
          [0, 1, 2, 3].map((i) => <KpiTileSkeleton key={i} spark={false} />)
        ) : (
          <>
            {HEALTH_LEVELS.map((l) => (
              <KpiTile key={l.key} lift={false} label={l.label} value={d.counts[l.key]} footnote={l.key === "healthy" ? "Score 70 or more" : l.key === "watch" ? "Score 45 to 69" : "Score under 45"} />
            ))}
            <KpiTile lift={false} label="Agency NPS" value={npsText(d.nps)} footnote="Last 120 days, all clients" />
          </>
        )}
      </section>

      <SectionCard flush title="Client health" description="Scored every day from results, pacing, responsiveness, invoices, feedback, tasks, onboarding and sync. Worst first.">
        {!d ? (
          <div className="space-y-2 p-5">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : d.clients.length === 0 ? (
          <EmptyState icon={HeartPulse} title="No clients yet" description="Clients you can open show up here once they are scored." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Client</TableHead>
                <TableHead className="text-right">Score</TableHead>
                <TableHead>Level</TableHead>
                <TableHead className="text-right">7 days</TableHead>
                <TableHead className="w-28">Trend</TableHead>
                <TableHead>Main reason</TableHead>
                <TableHead>Owner</TableHead>
                <TableHead className="text-right">NPS</TableHead>
                <TableHead>Last rating</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {d.clients.map((c) => (
                <TableRow key={c.workspaceId}>
                  <TableCell className="font-semibold">
                    <Link href={`/w/${c.workspaceId}/health?tab=client`} className="hover:underline">
                      {c.workspaceName}
                    </Link>
                  </TableCell>
                  <TableCell className="text-right text-base">
                    <ScoreNumber score={c.score} level={c.level} />
                  </TableCell>
                  <TableCell>
                    <HealthBadge level={c.level} />
                  </TableCell>
                  <TableCell className={c.change7d == null ? "text-right text-muted-foreground" : c.change7d < 0 ? "text-right text-destructive" : "text-right text-success"}>
                    {c.change7d == null ? "—" : `${c.change7d > 0 ? "+" : ""}${c.change7d}`}
                  </TableCell>
                  <TableCell>
                    <Sparkline data={c.trend} tone={c.change7d != null && c.change7d < 0 ? "bad" : "default"} animate={false} className="h-6" />
                  </TableCell>
                  <TableCell className="max-w-[280px] truncate text-muted-foreground" title={c.topReason ?? undefined}>
                    {c.topReason ?? "—"}
                  </TableCell>
                  <TableCell>{c.owner?.name ?? <span className="text-muted-foreground">Not set</span>}</TableCell>
                  <TableCell className="text-right">{npsText(c.nps)}</TableCell>
                  <TableCell>
                    <RatingPill score={c.lastRating} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </SectionCard>

      {d && (
        <SectionCard title="Agency NPS by month" description="% promoters (9–10) minus % detractors (0–6) across every client's answers that month.">
          {d.npsTrend.every((m) => m.responses === 0) ? (
            <p className="text-sm text-muted-foreground">No feedback answers yet. Turn on the survey for a client under “This client”.</p>
          ) : (
            <ChartContainer config={npsConfig} className="aspect-auto h-[220px] w-full">
              <BarChart data={d.npsTrend.map((m) => ({ ...m, label: monthLabel(m.month) }))}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} />
                <YAxis domain={[-100, 100]} tickLine={false} axisLine={false} width={40} />
                <ReferenceLine y={0} stroke="var(--border)" />
                <Tooltip formatter={(v, _n, p) => [`${npsText(v as number)} (${(p.payload as { responses: number }).responses} answers)`, "NPS"]} />
                <Bar dataKey="nps" fill="var(--color-nps)" radius={4} />
              </BarChart>
            </ChartContainer>
          )}
        </SectionCard>
      )}
    </div>
  );
}
