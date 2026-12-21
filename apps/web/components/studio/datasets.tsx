"use client";

import { DATASET_KIND_LABELS, datasetConnectorSchema, type DatasetConnector, type StudioDatasetDTO } from "@ashniva/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, Trash2, Upload } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useWorkspace } from "@/components/app/workspace-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";

const columnsOf = (d: StudioDatasetDTO) =>
  [d.columns.date && `Date: ${d.columns.date}`, d.columns.category && `Category: ${d.columns.category}`, d.columns.subcategory && `Sub-category: ${d.columns.subcategory}`, ...d.columns.values.map((v, i) => `Value ${i + 1}: ${v}`)].filter(Boolean).join(" · ");

const CONNECTORS = ["url", "postgres", "mysql", "bigquery", "youtube"] as const;
const ADDRESS_HINT = { url: "https://example.com/report.json", postgres: "postgres://user:password@db.example.com:5432/shop", mysql: "mysql://user:password@db.example.com:3306/shop" };

function ConnectForm({ name, bigquery, pending, onAdd }: { name: string; bigquery: { id: string; label: string }[]; pending: boolean; onAdd: (c: DatasetConnector) => void }) {
  const [type, setType] = useState<DatasetConnector["type"]>("url");
  const [v, setV] = useState({ url: "", query: "", connectionId: "", projectId: "", apiKey: "", channel: "" });
  const set = (patch: Partial<typeof v>) => setV({ ...v, ...patch });
  const raw =
    type === "url" ? { type, url: v.url }
    : type === "bigquery" ? { type, connectionId: v.connectionId || (bigquery[0]?.id ?? ""), projectId: v.projectId, query: v.query }
    : type === "youtube" ? { type, apiKey: v.apiKey, channel: v.channel }
    : { type, url: v.url, query: v.query };
  const parsed = datasetConnectorSchema.safeParse(raw);
  const needsQuery = type === "postgres" || type === "mysql" || type === "bigquery";
  return (
    <form
      className="space-y-2 border-t pt-3"
      aria-label="New connection"
      onSubmit={(e) => {
        e.preventDefault();
        if (parsed.success && name) onAdd(parsed.data);
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">Or connect</span>
        <Select value={type} onValueChange={(t) => setType(t as DatasetConnector["type"])}>
          <SelectTrigger className="h-9 w-48" aria-label="Kind of connection"><SelectValue /></SelectTrigger>
          <SelectContent>{CONNECTORS.map((c) => <SelectItem key={c} value={c}>{DATASET_KIND_LABELS[c]}</SelectItem>)}</SelectContent>
        </Select>
        {(type === "url" || type === "postgres" || type === "mysql") && <Input aria-label="Address" type={type === "url" ? "url" : "password"} autoComplete="off" placeholder={ADDRESS_HINT[type]} value={v.url} onChange={(e) => set({ url: e.target.value })} className="min-w-64 flex-1" />}
        {type === "youtube" && (
          <>
            <Input aria-label="Channel" placeholder="@handle or channel id" value={v.channel} onChange={(e) => set({ channel: e.target.value })} className="w-52" />
            <Input aria-label="YouTube API key" type="password" autoComplete="off" placeholder="Your YouTube Data API key" value={v.apiKey} onChange={(e) => set({ apiKey: e.target.value })} className="min-w-56 flex-1" />
          </>
        )}
        {type === "bigquery" &&
          (bigquery.length === 0 ? (
            <span className="text-xs text-muted-foreground">Sign in with Google for BigQuery under Settings → Exports first.</span>
          ) : (
            <>
              <Select value={v.connectionId || bigquery[0]!.id} onValueChange={(connectionId) => set({ connectionId })}>
                <SelectTrigger className="h-9 w-56" aria-label="Google account"><SelectValue /></SelectTrigger>
                <SelectContent>{bigquery.map((c) => <SelectItem key={c.id} value={c.id}>{c.label}</SelectItem>)}</SelectContent>
              </Select>
              <Input aria-label="Google Cloud project id" placeholder="Project id" value={v.projectId} onChange={(e) => set({ projectId: e.target.value })} className="w-48" />
            </>
          ))}
      </div>
      {needsQuery && <Textarea aria-label="Query" rows={3} className="font-mono text-xs" placeholder="SELECT day, product, sum(amount) AS sales FROM orders GROUP BY 1, 2" value={v.query} onChange={(e) => set({ query: e.target.value })} />}
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">Read now, then once a day. Passwords and keys are stored encrypted and never shown again. Use a read-only database user.</p>
        <Button size="sm" type="submit" disabled={!name || !parsed.success || pending}>Connect</Button>
      </div>
    </form>
  );
}

/** The workspace's own tables: upload a CSV or link a Google Sheet, then pick "Uploaded data" in a chart. */
export function Datasets({ ws }: { ws: string }) {
  const { can } = useWorkspace();
  const qc = useQueryClient();
  const key = ["studio-datasets", ws];
  const list = useQuery({ queryKey: key, queryFn: () => api<{ datasets: StudioDatasetDTO[]; bigquery: { id: string; label: string }[] }>(`/workspaces/${ws}/studio/datasets`) });
  const [name, setName] = useState("");
  const [sheetUrl, setSheetUrl] = useState("");
  const done = () => {
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ["studio-catalog", ws] });
  };
  const fail = (e: Error) => toast.error(e.message);
  const add = useMutation({
    mutationFn: (body: { name: string; csv?: string; sheetUrl?: string; connect?: DatasetConnector }) => api<StudioDatasetDTO & { skipped: number }>(`/workspaces/${ws}/studio/datasets`, { method: "POST", body }),
    onSuccess: (d) => {
      toast.success(`${d.name}: ${d.rowCount} rows added${d.skipped ? `, ${d.skipped} without a readable date left out` : ""}`);
      setName("");
      setSheetUrl("");
      done();
    },
    onError: fail,
  });
  const refresh = useMutation({ mutationFn: (id: string) => api(`/workspaces/${ws}/studio/datasets/${id}/refresh`, { method: "POST" }), onSuccess: () => (toast.success("Read again"), done()), onError: fail });
  const remove = useMutation({ mutationFn: (id: string) => api(`/workspaces/${ws}/studio/datasets/${id}`, { method: "DELETE" }), onSuccess: done, onError: fail });

  return (
    <details className="rounded-xl border bg-card p-4">
      <summary className="cursor-pointer text-sm font-semibold">Your own data ({list.data?.datasets.length ?? 0})</summary>
      <div className="mt-3 space-y-3">
        <p className="text-xs text-muted-foreground">Add a CSV, a Google Sheet shared by link, or a connection. The first date column, two text columns and three number columns are used.</p>
        <ul className="space-y-1">
          {list.data?.datasets.map((d) => (
            <li key={d.id} className="flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{d.name} <span className="font-normal text-muted-foreground">· {DATASET_KIND_LABELS[d.kind]} · {d.rowCount} rows</span></span>
                <span className="block truncate text-xs text-muted-foreground">{columnsOf(d)}</span>
                {d.lastError && <span role="alert" className="block text-xs text-destructive">Last read failed: {d.lastError}</span>}
              </span>
              {d.kind !== "csv" && <Button variant="ghost" size="icon" aria-label={`Read ${d.name} again`} disabled={refresh.isPending} onClick={() => refresh.mutate(d.id)}><RefreshCw /></Button>}
              <Button variant="ghost" size="icon" aria-label={`Delete ${d.name}`} onClick={() => window.confirm(`Delete "${d.name}" and its rows? Charts that use it will show no data.`) && remove.mutate(d.id)}><Trash2 /></Button>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-2">
          <Input aria-label="Data set name" placeholder="Name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} className="w-44" />
          <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm font-medium has-disabled:opacity-50">
            <Upload className="size-4" /> Upload CSV
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              disabled={add.isPending}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                if (file.size > 900_000) return void toast.error("That file is too big. Keep it under 900 KB.");
                add.mutate({ name: name.trim() || file.name.replace(/\.csv$/i, "").slice(0, 60), csv: await file.text() });
              }}
            />
          </label>
          <Input aria-label="Google Sheet link" placeholder="or paste a Google Sheet link" value={sheetUrl} onChange={(e) => setSheetUrl(e.target.value)} className="min-w-56 flex-1" />
          <Button size="sm" disabled={!name.trim() || !sheetUrl.trim() || add.isPending} onClick={() => add.mutate({ name: name.trim(), sheetUrl: sheetUrl.trim() })}>Add sheet</Button>
        </div>
        {can("integrations:manage") && <ConnectForm name={name.trim()} bigquery={list.data?.bigquery ?? []} pending={add.isPending} onAdd={(connect) => add.mutate({ name: name.trim(), connect })} />}
      </div>
    </details>
  );
}
