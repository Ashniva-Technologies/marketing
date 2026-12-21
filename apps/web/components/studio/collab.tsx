"use client";

import { QUERY_WIDGETS, STUDIO_SOURCES, type DashboardAccessDTO, type DashboardAlertDTO, type DashboardCommentDTO, type DashboardDTO, type StudioWidget } from "@ashniva/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, FolderInput, Lock, MessageSquare, Sparkles, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { timeAgo } from "@/lib/format";

const select = "h-9 rounded-lg border bg-card px-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";
const fail = (e: Error) => toast.error(e.message);
type Chart = Extract<StudioWidget, { query: unknown }>;

const chartsOf = (d: DashboardDTO) => d.doc.pages.flatMap((p) => p.widgets).filter((w): w is Chart => (QUERY_WIDGETS as readonly string[]).includes(w.type));
const chartName = (w: Chart) => w.title || w.query.metrics.map((m) => STUDIO_SOURCES[w.query.source].measures[m]?.label ?? m).join(", ");

function useList<T>(url: string, open: boolean) {
  return useQuery({ queryKey: ["dashboard-collab", url], queryFn: () => api<T>(url), enabled: open });
}
function useSend(url: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (o: { path?: string; method: "POST" | "PUT" | "DELETE"; body?: unknown }) => api(`${url}${o.path ?? ""}`, { method: o.method, body: o.body }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["dashboard-collab", url] }),
    onError: fail,
  });
}

function Comments({ base, dash }: { base: string; dash: DashboardDTO }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [chart, setChart] = useState("");
  const url = `${base}/comments`;
  const list = useList<{ comments: DashboardCommentDTO[] }>(url, open);
  const send = useSend(url);
  const charts = chartsOf(dash);
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}><MessageSquare /> Comments</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Comments</DialogTitle><DialogDescription>Only your team sees these, never clients or people with a link.</DialogDescription></DialogHeader>
          <ul className="max-h-72 space-y-2 overflow-auto">
            {list.data?.comments.length === 0 && <li className="text-sm text-muted-foreground">No comments yet.</li>}
            {list.data?.comments.map((c) => (
              <li key={c.id} className={c.resolved ? "rounded-lg border p-2 opacity-50" : "rounded-lg border p-2"}>
                <p className="text-xs text-muted-foreground"><span className="font-semibold text-foreground">{c.author}</span> · {timeAgo(c.createdAt)}{c.widgetId ? ` · ${charts.find((w) => w.id === c.widgetId) ? chartName(charts.find((w) => w.id === c.widgetId)!) : "a removed chart"}` : ""}</p>
                <p className="whitespace-pre-wrap text-sm">{c.body}</p>
                <div className="flex justify-end gap-1">
                  <Button variant="ghost" size="sm" onClick={() => send.mutate({ path: `/${c.id}/resolve`, method: "POST" })}>{c.resolved ? "Reopen" : "Resolve"}</Button>
                  {c.mine && <Button variant="ghost" size="icon" aria-label="Delete comment" onClick={() => send.mutate({ path: `/${c.id}`, method: "DELETE" })}><Trash2 /></Button>}
                </div>
              </li>
            ))}
          </ul>
          <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) send.mutate({ method: "POST", body: { body: text.trim(), widgetId: chart || null } }, { onSuccess: () => setText("") }); }}>
            <select aria-label="About" className={`${select} w-full`} value={chart} onChange={(e) => setChart(e.target.value)}>
              <option value="">About the whole dashboard</option>
              {charts.map((w) => <option key={w.id} value={w.id}>{chartName(w)}</option>)}
            </select>
            <textarea aria-label="Your comment" maxLength={2000} rows={3} value={text} onChange={(e) => setText(e.target.value)} className="w-full rounded-lg border bg-card p-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" />
            <div className="flex justify-end"><Button size="sm" type="submit" disabled={!text.trim() || send.isPending}>Comment</Button></div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Alerts({ base, dash }: { base: string; dash: DashboardDTO }) {
  const [open, setOpen] = useState(false);
  const charts = chartsOf(dash).filter((w) => w.query.metrics.some((m) => !m.startsWith("calc:")));
  const [widgetId, setWidgetId] = useState("");
  const [direction, setDirection] = useState<"above" | "below">("above");
  const [threshold, setThreshold] = useState("");
  const url = `${base}/alerts`;
  const list = useList<{ alerts: DashboardAlertDTO[] }>(url, open);
  const send = useSend(url);
  const chosen = charts.find((w) => w.id === widgetId) ?? charts[0];
  const [metric, setMetric] = useState("");
  const metrics = chosen?.query.metrics.filter((m) => !m.startsWith("calc:")) ?? [];
  const picked = metrics.includes(metric) ? metric : metrics[0];
  const label = (w: Chart | undefined, m: string) => (w ? (STUDIO_SOURCES[w.query.source].measures[m]?.label ?? m) : m);
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}><Bell /> Alerts</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>My alerts</DialogTitle><DialogDescription>Checked every hour against the published dashboard&apos;s date range. You&apos;re told in the app, by email and on your Slack alert channels.</DialogDescription></DialogHeader>
          <ul className="max-h-48 space-y-1 overflow-auto">
            {list.data?.alerts.map((a) => (
              <li key={a.id} className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm">
                <span className="min-w-0 flex-1 truncate">{label(charts.find((w) => w.id === a.widgetId), a.metric)} {a.direction} {a.threshold}{a.lastValue != null && <span className="text-muted-foreground"> · now {Math.round(a.lastValue * 100) / 100}</span>}</span>
                <Button variant="ghost" size="icon" aria-label="Delete alert" onClick={() => send.mutate({ path: `/${a.id}`, method: "DELETE" })}><Trash2 /></Button>
              </li>
            ))}
          </ul>
          {!chosen ? (
            <p className="text-sm text-muted-foreground">Add a chart to the dashboard first.</p>
          ) : (
            <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (threshold !== "" && picked) send.mutate({ method: "POST", body: { widgetId: chosen.id, metric: picked, direction, threshold: Number(threshold) } }, { onSuccess: () => setThreshold("") }); }}>
              <select aria-label="Chart" className={select} value={chosen.id} onChange={(e) => setWidgetId(e.target.value)}>{charts.map((w) => <option key={w.id} value={w.id}>{chartName(w)}</option>)}</select>
              <select aria-label="Number" className={select} value={picked} onChange={(e) => setMetric(e.target.value)}>{metrics.map((m) => <option key={m} value={m}>{label(chosen, m)}</option>)}</select>
              <select aria-label="When" className={select} value={direction} onChange={(e) => setDirection(e.target.value as "above" | "below")}><option value="above">goes above</option><option value="below">goes below</option></select>
              <Input aria-label="Value" type="number" step="any" className="w-28" value={threshold} onChange={(e) => setThreshold(e.target.value)} />
              <Button size="sm" type="submit" disabled={threshold === "" || send.isPending}>Add</Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function Access({ base }: { base: string }) {
  const [open, setOpen] = useState(false);
  const url = `${base}/access`;
  const data = useList<DashboardAccessDTO>(url, open);
  const send = useSend(url);
  const [picked, setPicked] = useState<string[] | null>(null);
  const chosen = picked ?? data.data?.userIds ?? [];
  const restricted = picked ? picked.length > 0 : (data.data?.userIds.length ?? 0) > 0;
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}><Lock /> Access</Button>
      <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setPicked(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Who can open this</DialogTitle><DialogDescription>Tick people to limit it to them. With nobody ticked, everyone in the workspace can. Share links and the client portal are set separately.</DialogDescription></DialogHeader>
          <ul className="max-h-72 space-y-1 overflow-auto">
            {data.data?.members.map((m) => (
              <li key={m.id}>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" disabled={m.always} checked={m.always || chosen.includes(m.id)} onChange={(e) => setPicked(e.target.checked ? [...chosen, m.id] : chosen.filter((x) => x !== m.id))} />
                  {m.name} <span className="text-xs text-muted-foreground">{m.role.toLowerCase()}{m.always ? " · always" : ""}</span>
                </label>
              </li>
            ))}
          </ul>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">{restricted ? "Limited to the people ticked" : "Open to the whole workspace"}</span>
            <Button size="sm" disabled={picked === null || send.isPending} onClick={() => send.mutate({ method: "PUT", body: { userIds: chosen } }, { onSuccess: () => { toast.success("Saved"); setOpen(false); setPicked(null); } })}>Save</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Ask({ base }: { base: string }) {
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const ask = useMutation({ mutationFn: () => api<{ answer: string }>(`${base}/ask`, { method: "POST", body: { question: question.trim() } }), onError: fail });
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}><Sparkles /> Ask</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Ask about these numbers</DialogTitle><DialogDescription>Answered by AI from this dashboard&apos;s charts and date range. Uses AI tokens. Check important figures against the charts.</DialogDescription></DialogHeader>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (question.trim().length > 2) ask.mutate(); }}>
            <Input aria-label="Your question" maxLength={500} placeholder="Which platform brought the cheapest leads?" value={question} onChange={(e) => setQuestion(e.target.value)} />
            <Button size="sm" type="submit" disabled={question.trim().length < 3 || ask.isPending}>{ask.isPending ? "Thinking…" : "Ask"}</Button>
          </form>
          {ask.data && <p className="max-h-72 overflow-auto whitespace-pre-wrap rounded-lg border p-3 text-sm">{ask.data.answer}</p>}
        </DialogContent>
      </Dialog>
    </>
  );
}

/** The team's buttons on a dashboard. Clients never get these. */
export function Collab({ ws, dash, canShare }: { ws: string; dash: DashboardDTO; canShare: boolean }) {
  const base = `/workspaces/${ws}/dashboards/${dash.id}`;
  const qc = useQueryClient();
  const folder = useMutation({
    mutationFn: (name: string) => api(`${base}/folder`, { method: "PUT", body: { folder: name || null } }),
    onSuccess: () => {
      toast.success("Moved");
      void qc.invalidateQueries({ queryKey: ["dashboards", ws] });
      void qc.invalidateQueries({ queryKey: ["dashboard", ws, dash.id] });
    },
    onError: fail,
  });
  return (
    <>
      <Ask base={base} />
      <Comments base={base} dash={dash} />
      {dash.publishedVersion != null && <Alerts base={base} dash={dash} />}
      {canShare && <Access base={base} />}
      {dash.canEdit && (
        <Button variant="outline" size="sm" onClick={() => { const name = window.prompt("Folder name (leave empty to take it out)", dash.folder ?? ""); if (name !== null) folder.mutate(name.trim()); }}>
          <FolderInput /> {dash.folder ?? "Folder"}
        </Button>
      )}
    </>
  );
}
