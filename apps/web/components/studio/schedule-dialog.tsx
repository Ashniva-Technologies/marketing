"use client";

import type { DashboardScheduleDTO } from "@ashniva/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12}:00 ${h < 12 ? "AM" : "PM"}`;

type Form = { frequency: "DAILY" | "WEEKLY" | "MONTHLY"; hour: number; dayOfWeek: number; dayOfMonth: number; recipients: string };
const DEFAULT: Form = { frequency: "WEEKLY", hour: 9, dayOfWeek: 1, dayOfMonth: 1, recipients: "" };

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
    mutationFn: () => api<DashboardScheduleDTO>(url, { method: "PUT", body: { frequency: f.frequency, hour: f.hour, dayOfWeek: f.dayOfWeek, dayOfMonth: f.dayOfMonth, recipients: list } }),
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
    onSuccess: done("Sent to the recipients"),
    onError: (e) => toast.error(e.message),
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
export function ScheduleDialog({ ws, dashboardId }: { ws: string; dashboardId: string }) {
  const q = useQuery({ queryKey: ["dashboard-schedule", ws, dashboardId], queryFn: () => api<DashboardScheduleDTO | null>(`/workspaces/${ws}/dashboards/${dashboardId}/schedule`) });
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline"><CalendarClock /> {q.data ? "Scheduled" : "Schedule"}</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Email this dashboard</DialogTitle>
          <DialogDescription>Send the published dashboard as a PDF on a schedule.</DialogDescription>
        </DialogHeader>
        {q.isPending ? <p className="text-sm text-muted-foreground">Loading…</p> : <ScheduleForm key={q.data?.nextRunAt ?? "new"} ws={ws} dashboardId={dashboardId} current={q.data ?? null} />}
      </DialogContent>
    </Dialog>
  );
}
