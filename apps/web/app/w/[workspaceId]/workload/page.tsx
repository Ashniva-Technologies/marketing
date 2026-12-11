"use client";

import { LOAD_LABEL, WORKLOAD_WEEKS, money, mondayOf, type LoadLevel, type WorkloadDTO, type WorkloadMemberDTO } from "@ashniva/shared";
import { addDays, format, parseISO } from "date-fns";
import { ArrowRightLeft, ChevronLeft, ChevronRight, Pencil, UsersRound } from "lucide-react";
import { useState } from "react";
import { EmptyState, ErrorState, LoadingState } from "@/components/app/states";
import { PageHeader } from "@/components/app/page-header";
import { useWorkspace } from "@/components/app/workspace-context";
import { NativeSelect } from "@/components/landing/native-select";
import { NoAccess } from "@/components/settings/no-access";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { KpiTile } from "@/components/ui/kpi-tile";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SectionCard } from "@/components/ui/section-card";
import { Segmented, segmentedItemClass } from "@/components/ui/segmented";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { api } from "@/lib/api";
import { shortDate } from "@/lib/format";
import { useWorkload, useWorkloadMutation, useWorkloadTasks } from "@/lib/agency-ops-queries";
import { cn } from "@/lib/utils";

const LOAD_TONE: Record<LoadLevel, "secondary" | "info" | "success" | "warning" | "destructive"> = { idle: "secondary", light: "info", healthy: "success", busy: "warning", over: "destructive" };

/** Team workload across every client: open and overdue tasks per person, hours against weekly capacity, and moving tasks around. */
export default function WorkloadPage() {
  const { org, can } = useWorkspace();
  const [weeks, setWeeks] = useState<number>(1);
  const [week, setWeek] = useState(() => mondayOf(format(new Date(), "yyyy-MM-dd")));
  const [view, setView] = useState<"table" | "heatmap">("table");
  const [openMember, setOpenMember] = useState<{ userId: string; name: string } | null>(null);
  const allowed = can("tasks:manage");
  const q = useWorkload(org.id, weeks, week, allowed);
  const shift = (n: number) => setWeek((w) => format(addDays(parseISO(w), 7 * n), "yyyy-MM-dd"));

  const header = (
    <PageHeader
      title="Team workload"
      description="Who is working on what across all your clients, and who has room for more."
      actions={
        allowed && (
          <>
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="icon-sm" aria-label="Previous week" onClick={() => shift(-1)}>
                <ChevronLeft />
              </Button>
              <span className="min-w-36 text-center text-sm font-semibold tabular-nums">{q.data ? `${shortDate(q.data.range.from)} – ${shortDate(q.data.range.to)}` : "…"}</span>
              <Button variant="ghost" size="icon-sm" aria-label="Next week" onClick={() => shift(1)}>
                <ChevronRight />
              </Button>
            </div>
            <NativeSelect aria-label="Weeks" className="w-32" value={weeks} onChange={(e) => setWeeks(Number(e.target.value))}>
              {WORKLOAD_WEEKS.map((w) => (
                <option key={w} value={w}>
                  {w === 1 ? "1 week" : `${w} weeks`}
                </option>
              ))}
            </NativeSelect>
            <Segmented className="w-fit" role="group" aria-label="Workload view">
              {(["table", "heatmap"] as const).map((v) => (
                <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={segmentedItemClass}>
                  {v === "table" ? "People" : "By client"}
                </button>
              ))}
            </Segmented>
          </>
        )
      }
    />
  );

  if (!allowed) {
    return (
      <div className="space-y-6">
        {header}
        <NoAccess what="team workload" />
      </div>
    );
  }
  return (
    <div className="space-y-6">
      {header}
      {q.isPending ? (
        <LoadingState />
      ) : q.isError ? (
        <ErrorState message="Couldn't load the team's workload." onRetry={() => void q.refetch()} />
      ) : (
        <>
          <Totals d={q.data} />
          {q.data.members.length === 0 ? (
            <EmptyState icon={UsersRound} title="No team members yet" description="Invite your team under Settings → Members." />
          ) : view === "table" ? (
            <PeopleTable d={q.data} orgId={org.id} onOpen={(m) => setOpenMember({ userId: m.userId, name: m.name })} />
          ) : (
            <Heatmap d={q.data} onOpen={(m) => setOpenMember({ userId: m.userId, name: m.name })} />
          )}
          {!q.data.canSeeHours && <p className="text-xs text-muted-foreground">Hours, capacity and cost are for owners and admins. You see tasks in the clients you work on.</p>}
        </>
      )}
      {openMember && q.data && <TasksSheet orgId={org.id} member={openMember} d={q.data} onClose={() => setOpenMember(null)} />}
    </div>
  );
}

function Totals({ d }: { d: WorkloadDTO }) {
  const t = d.totals;
  return (
    <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile lift={false} label="Open tasks" value={t.openTasks} footnote={`${d.workspaces.length} client${d.workspaces.length === 1 ? "" : "s"}`} />
      <KpiTile lift={false} label="Overdue" value={t.overdueTasks} footnote={t.overdueTasks ? "Past their due date" : "Nothing late"} />
      <KpiTile lift={false} label="Unassigned" value={t.unassigned} footnote="Open tasks with nobody on them" />
      {t.hours != null && t.capacity != null ? (
        <KpiTile lift={false} label="Hours logged" value={`${t.hours} h`} footnote={`of ${t.capacity} h capacity (${t.capacity ? Math.round((t.hours / t.capacity) * 100) : 0}%)`} />
      ) : (
        <KpiTile lift={false} label="Team" value={d.members.length} footnote="People who take tasks" />
      )}
    </section>
  );
}

function Utilization({ m }: { m: WorkloadMemberDTO }) {
  if (m.utilizationPct == null || m.hours == null) return <span className="text-muted-foreground">—</span>;
  const pct = Math.min(100, m.utilizationPct);
  return (
    <div className="grid gap-1">
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div className={cn("h-full rounded-full", m.utilizationPct > 110 ? "bg-destructive" : m.utilizationPct >= 90 ? "bg-warning" : "bg-primary")} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs tabular-nums text-muted-foreground">
        {m.hours} / {m.capacity} h · {m.utilizationPct}%
      </span>
    </div>
  );
}

function PeopleTable({ d, orgId, onOpen }: { d: WorkloadDTO; orgId: string; onOpen: (m: WorkloadMemberDTO) => void }) {
  return (
    <SectionCard rise flush title="People" description={d.canSeeHours ? "Hours come from the time log; capacity is per week (40 h unless you set it)." : "Open and overdue tasks in your clients."}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="px-5 py-2 font-semibold">Person</th>
              <th className="px-3 py-2 text-right font-semibold">Open</th>
              <th className="px-3 py-2 text-right font-semibold">Overdue</th>
              <th className="px-3 py-2 text-right font-semibold">Due this week</th>
              <th className="px-3 py-2 text-right font-semibold">Done</th>
              <th className="px-3 py-2 text-right font-semibold">Clients</th>
              {d.canSeeHours && <th className="w-48 px-3 py-2 font-semibold">Hours vs capacity</th>}
              {d.canSeeCost && <th className="px-3 py-2 text-right font-semibold">Cost</th>}
              <th className="px-3 py-2 font-semibold">Load</th>
              <th className="px-5 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y">
            {d.members.map((m) => (
              <tr key={m.userId}>
                <td className="max-w-[220px] px-5 py-2.5">
                  <p className="truncate font-semibold">{m.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{m.role.toLowerCase()}</p>
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">{m.openTasks}</td>
                <td className={cn("px-3 py-2.5 text-right tabular-nums", m.overdueTasks > 0 && "font-semibold text-destructive")}>{m.overdueTasks}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{m.dueThisWeek}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{m.doneInRange}</td>
                <td className="px-3 py-2.5 text-right tabular-nums" title={`${m.activeClients} active in this period`}>
                  {m.clients}
                </td>
                {d.canSeeHours && (
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-1.5">
                      <div className="min-w-0 flex-1">
                        <Utilization m={m} />
                      </div>
                      {d.canEditCapacity && <CapacityEdit orgId={orgId} m={m} weeks={d.range.weeks} />}
                    </div>
                  </td>
                )}
                {d.canSeeCost && <td className="px-3 py-2.5 text-right tabular-nums">{m.cost != null ? money(m.cost, d.currency) : "—"}</td>}
                <td className="px-3 py-2.5">
                  <Badge variant={LOAD_TONE[m.load]}>{LOAD_LABEL[m.load]}</Badge>
                </td>
                <td className="px-5 py-2.5 text-right">
                  <Button variant="ghost" size="sm" disabled={m.openTasks === 0} onClick={() => onOpen(m)}>
                    <ArrowRightLeft /> Tasks
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SectionCard>
  );
}

function CapacityEdit({ orgId, m, weeks }: { orgId: string; m: WorkloadMemberDTO; weeks: number }) {
  // Capacity in the table covers the whole range; the setting is per week.
  const weekly = m.capacity != null && !m.capacityIsDefault ? Math.round((m.capacity / weeks) * 10) / 10 : 40;
  const [open, setOpen] = useState(false);
  const [hours, setHours] = useState(String(weekly));
  const save = useWorkloadMutation(orgId, () => api(`/orgs/${orgId}/workload/capacity`, { method: "PUT", body: { userId: m.userId, weeklyHours: Number(hours) } }), {
    success: `Capacity saved for ${m.name}.`,
    onSuccess: () => setOpen(false),
  });
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Weekly capacity of ${m.name}`}>
          <Pencil />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-60 space-y-2.5 p-3">
        <label htmlFor={`cap-${m.userId}`} className="text-sm font-semibold">
          Hours a week
        </label>
        <Input id={`cap-${m.userId}`} type="number" min={0} max={80} step={0.5} value={hours} onChange={(e) => setHours(e.target.value)} />
        <p className="text-xs text-muted-foreground">Part-timers and people on leave: lower it so their load reads right.</p>
        <Button size="sm" className="w-full" loading={save.isPending} disabled={hours === "" || Number(hours) < 0 || Number(hours) > 80} onClick={() => save.mutate(undefined)}>
          Save
        </Button>
      </PopoverContent>
    </Popover>
  );
}

/** People × clients: each cell is shaded by open tasks, with overdue ones in red. */
function Heatmap({ d, onOpen }: { d: WorkloadDTO; onOpen: (m: WorkloadMemberDTO) => void }) {
  const max = Math.max(1, ...d.members.flatMap((m) => m.cells.map((c) => c.open)));
  const workspaces = d.workspaces.filter((w) => d.members.some((m) => m.cells.some((c) => c.workspaceId === w.id)) || w.unassigned > 0);
  return (
    <SectionCard rise flush title="By client" description="Darker means more open tasks; a red number means overdue ones. Click a row to move tasks.">
      {workspaces.length === 0 ? (
        <EmptyState icon={UsersRound} title="No open tasks or hours in this period" />
      ) : (
        <div className="overflow-x-auto">
          <table className="text-sm">
            <thead>
              <tr className="border-b">
                <th className="sticky left-0 bg-card px-5 py-2 text-left text-xs font-semibold text-muted-foreground">Person</th>
                {workspaces.map((w) => (
                  <th key={w.id} className="h-28 w-14 px-1 pb-2 align-bottom">
                    <span className="mx-auto block max-h-28 truncate text-xs font-semibold text-muted-foreground [writing-mode:vertical-rl] rotate-180" title={w.name}>
                      {w.name}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.members.map((m) => (
                <tr key={m.userId} className="cursor-pointer hover:bg-muted/40" onClick={() => m.openTasks > 0 && onOpen(m)}>
                  <td className="sticky left-0 max-w-[200px] truncate bg-card px-5 py-1.5 font-semibold">{m.name}</td>
                  {workspaces.map((w) => {
                    const c = m.cells.find((x) => x.workspaceId === w.id);
                    const a = c ? c.open / max : 0;
                    return (
                      <td key={w.id} className="p-1">
                        <div
                          className={cn("flex size-12 flex-col items-center justify-center rounded-lg text-xs tabular-nums", !c && "bg-muted/40")}
                          style={c ? { background: `color-mix(in oklch, var(--primary) ${Math.round(10 + a * 70)}%, var(--card))`, color: a > 0.55 ? "var(--primary-foreground)" : undefined } : undefined}
                          title={c ? `${w.name}: ${c.open} open, ${c.overdue} overdue${c.hours != null ? `, ${c.hours} h` : ""}` : `${w.name}: nothing`}
                        >
                          {c && (
                            <>
                              <span className="font-bold">{c.open}</span>
                              {c.overdue > 0 && <span className="rounded bg-destructive px-1 text-[10px] font-bold text-white">{c.overdue}</span>}
                              {c.hours != null && c.hours > 0 && c.overdue === 0 && <span className="text-[10px] opacity-80">{c.hours}h</span>}
                            </>
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr className="border-t">
                <td className="sticky left-0 bg-card px-5 py-1.5 text-xs font-semibold text-muted-foreground">Unassigned</td>
                {workspaces.map((w) => (
                  <td key={w.id} className="p-1 text-center text-xs tabular-nums text-muted-foreground">
                    {w.unassigned || ""}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </SectionCard>
  );
}

/** A person's open tasks, each with who to give it to (the task board's own update, so it is audit-logged there). */
function TasksSheet({ orgId, member, d, onClose }: { orgId: string; member: { userId: string; name: string }; d: WorkloadDTO; onClose: () => void }) {
  const tasks = useWorkloadTasks(orgId, member.userId);
  const reassign = useWorkloadMutation(
    orgId,
    (v: { workspaceId: string; taskId: string; assigneeId: string | null }) => api(`/workspaces/${v.workspaceId}/tasks/${v.taskId}`, { method: "PATCH", body: { assigneeId: v.assigneeId } }),
    { success: "Task moved.", onSuccess: () => void tasks.refetch() },
  );
  const people = [...d.members].sort((a, b) => (a.utilizationPct ?? a.openTasks) - (b.utilizationPct ?? b.openTasks));
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{member.name}&apos;s open tasks</SheetTitle>
          <SheetDescription>Move tasks to someone with room. People are listed least loaded first.</SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-6">
          {tasks.isPending ? (
            <LoadingState />
          ) : !tasks.data?.length ? (
            <EmptyState icon={UsersRound} title="No open tasks" />
          ) : (
            <ul className="divide-y rounded-xl border">
              {tasks.data.map((t) => (
                <li key={t.id} className="grid gap-2 p-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{t.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {t.workspace}
                      {t.dueAt && <span className={cn(t.overdue && "font-semibold text-destructive")}> · due {shortDate(t.dueAt)}</span>}
                      {` · ${t.status.replaceAll("_", " ").toLowerCase()}`}
                    </p>
                  </div>
                  <NativeSelect
                    aria-label={`Assign ${t.title}`}
                    value={t.assigneeId ?? ""}
                    disabled={reassign.isPending}
                    onChange={(e) => reassign.mutate({ workspaceId: t.workspaceId, taskId: t.id, assigneeId: e.target.value || null })}
                  >
                    <option value="">Nobody</option>
                    {people.map((p) => (
                      <option key={p.userId} value={p.userId}>
                        {p.name} · {p.utilizationPct != null ? `${p.utilizationPct}% booked` : `${p.openTasks} open`}
                      </option>
                    ))}
                  </NativeSelect>
                </li>
              ))}
            </ul>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
