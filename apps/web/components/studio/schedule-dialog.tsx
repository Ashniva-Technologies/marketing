"use client";

import { PRESET_TITLES, REPORT_PRESETS, type DashboardScheduleDTO, type ReportPreset } from "@ashniva/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { useScheduleRuns } from "@/lib/studio-extra-queries";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const STATUS: Record<string, string> = { SUCCESS: "Sent", FAILED: "Failed", SKIPPED: "Skipped" };
const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12}:00 ${h < 12 ? "AM" : "PM"}`;

type Form = { frequency: "DAILY" | "WEEKLY" | "MONTHLY"; hour: number; dayOfWeek: number; dayOfMonth: number; recipients: string; datePreset: ReportPreset | null; attachCsv: boolean; slack: boolean };
const DEFAULT: Form = { frequency: "WEEKLY", hour: 9, dayOfWeek: 1, dayOfMonth: 1, recipients: "", datePreset: null, attachCsv: false, slack: false };

function RunHistory({ ws, dashboardId }: { ws: string; dashboardId: string }) {
  const runs = useScheduleRuns(ws, dashboardId, true);
  if (!runs.data?.length) return null;
  return (
    <section aria-label="Send history" className="space-y-1.5 border-t pt-3">
      <h3 className="text-sm font-semibold">Send history</h3>
      <ul className="max-h-40 divide-y overflow-auto text-sm">
        {runs.data.map((r) => (
          <li key={r.id} className="flex items-center justify-between gap-3 py-1.5">
            <span><span className={r.status === "FAILED" ? "font-semibold text-destructive" : "font-medium"}>{STATUS[r.status]}</span>{r.trigger === "manual" ? " · sent by hand" : ""}{r.error ? <span className="block text-xs text-muted-foreground">{r.error}</span> : null}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{new Date(r.createdAt).toLocaleString()}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ScheduleForm({ ws, dashboardId, current }: { ws: string; dashboardId: string; current: DashboardScheduleDTO | null }) {
  const qc = useQueryClient();
  const key = ["dashboard-schedule", ws, dashboardId];
  const url = `/workspaces/${ws}/dashboards/${dashboardId}/schedule`;
  const [f, setF] = useState<Form>(current ? { ...current, recipients: current.recipients.join("\n") } : DEFAULT);
  const list = f.recipients.split(/[\s,;]+/).filter(Boolean);
  const done = (msg: string) => (s: unknown) => {
    qc.setQueryData(key, s ?? null);
    toast.success(msg);
  };
  const save = useMutation({
    mutationFn: () => api<DashboardScheduleDTO>(url, { method: "PUT", body: { frequency: f.frequency, hour: f.hour, dayOfWeek: f.dayOfWeek, dayOfMonth: f.dayOfMonth, recipients: list, datePreset: f.datePreset, attachCsv: f.attachCsv, slack: f.slack } }),
    onSuccess: done("Schedule saved"),
    onError: (e) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: () => api(url, { method: "DELETE" }),
    onSuccess: () => {
      qc.setQueryData(key, null);
      setF(DEFAULT);
      toast.success("Schedule removed");
    },
    onError: (e) => toast.error(e.message),
  });
  const sendNow = useMutation({
    mutationFn: () => api<DashboardScheduleDTO>(`${url}/send-now`, { method: "POST" }),
    onSuccess: (s) => { done("Sent to the recipients")(s); void qc.invalidateQueries({ queryKey: ["dashboard-schedule-runs", ws, dashboardId] }); },
    onError: (e) => { toast.error(e.message); void qc.invalidateQueries({ queryKey: ["dashboard-schedule-runs", ws, dashboardId] }); },
  });
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }));

  return (
    <form
      className="space-y-3"
      aria-label="Email schedule"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label>Repeat</Label>
          <Select value={f.frequency} onValueChange={(v) => set("frequency", v as Form["frequency"])}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="DAILY">Every day</SelectItem>
              <SelectItem value="WEEKLY">Every week</SelectItem>
              <SelectItem value="MONTHLY">Every month</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {f.frequency === "WEEKLY" && (
          <div className="space-y-1.5">
            <Label>On</Label>
            <Select value={String(f.dayOfWeek)} onValueChange={(v) => set("dayOfWeek", Number(v))}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{DAYS.map((d, i) => <SelectItem key={d} value={String(i)}>{d}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        )}
        {f.frequency === "MONTHLY" && (
          <div className="space-y-1.5">
            <Label>On day</Label>
            <Select value={String(f.dayOfMonth)} onValueChange={(v) => set("dayOfMonth", Number(v))}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{Array.from({ length: 28 }, (_, i) => <SelectItem key={i} value={String(i + 1)}>{i + 1}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        )}
        <div className="space-y-1.5">
          <Label>At</Label>
          <Select value={String(f.hour)} onValueChange={(v) => set("hour", Number(v))}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{Array.from({ length: 24 }, (_, h) => <SelectItem key={h} value={String(h)}>{hourLabel(h)}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="sched-to">Send to</Label>
        <Textarea id="sched-to" rows={3} value={f.recipients} onChange={(e) => set("recipients", e.target.value)} placeholder="client@example.com" />
        <p className="text-xs text-muted-foreground">One email address per line. Times are in the workspace&apos;s timezone. The PDF shows the published dashboard.</p>
      </div>
      <div className="grid items-end gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label>Date range</Label>
          <Select value={f.datePreset ?? "own"} onValueChange={(v) => set("datePreset", v === "own" ? null : (v as ReportPreset))}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="own">As the dashboard is published</SelectItem>
              {REPORT_PRESETS.map((p) => <SelectItem key={p} value={p}>{PRESET_TITLES[p]}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <label className="flex h-9 items-center justify-between gap-3 text-sm">
          <span>Also attach the numbers (CSV)</span>
          <Switch checked={f.attachCsv} onCheckedChange={(v) => set("attachCsv", v)} aria-label="Also attach the numbers as CSV" />
        </label>
        <label className="flex h-9 items-center justify-between gap-3 text-sm">
          <span>Also post the headline numbers to Slack</span>
          <Switch checked={f.slack} onCheckedChange={(v) => set("slack", v)} aria-label="Also post to Slack" />
        </label>
      </div>
      {current && (
        <p className="text-sm text-muted-foreground">
          Next email: {new Date(current.nextRunAt).toLocaleString()}
          {current.lastRunAt && ` · Last: ${current.lastStatus === "SUCCESS" ? "sent" : current.lastStatus === "SKIPPED" ? "skipped" : "failed"} ${new Date(current.lastRunAt).toLocaleDateString()}`}
          {current.lastStatus !== "SUCCESS" && current.lastError ? ` (${current.lastError})` : ""}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending || list.length === 0}>{current ? "Save changes" : "Start schedule"}</Button>
        {current && <Button type="button" variant="outline" onClick={() => sendNow.mutate()} disabled={sendNow.isPending}>Send now</Button>}
        {current && <Button type="button" variant="ghost" onClick={() => remove.mutate()} disabled={remove.isPending}>Remove</Button>}
      </div>
    </form>
  );
}

/** Email the published dashboard as a PDF every day, week or month. */
export function ScheduleDialog({ ws, dashboardId, open, onOpenChange }: { ws: string; dashboardId: string; open?: boolean; onOpenChange?: (o: boolean) => void }) {
  const q = useQuery({ queryKey: ["dashboard-schedule", ws, dashboardId], queryFn: () => api<DashboardScheduleDTO | null>(`/workspaces/${ws}/dashboards/${dashboardId}/schedule`) });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open === undefined && (
        <DialogTrigger asChild>
          <Button variant="outline"><CalendarClock /> {q.data ? "Scheduled" : "Schedule"}</Button>
        </DialogTrigger>
      )}
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Email this dashboard</DialogTitle>
          <DialogDescription>Send the published dashboard as a PDF on a schedule.</DialogDescription>
        </DialogHeader>
        {q.isPending ? <p className="text-sm text-muted-foreground">Loading…</p> : <ScheduleForm key={q.data?.nextRunAt ?? "new"} ws={ws} dashboardId={dashboardId} current={q.data ?? null} />}
        {q.data && <RunHistory ws={ws} dashboardId={dashboardId} />}
      </DialogContent>
    </Dialog>
  );
}
