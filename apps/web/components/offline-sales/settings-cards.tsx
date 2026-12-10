"use client";

import {
  OFFLINE_SALE_FIELD_INFO,
  OFFLINE_SALE_FIELDS,
  PLATFORM_INFO,
  type OfflineImportDTO,
  type OfflineImportResultDTO,
  type OfflineParseDTO,
  type OfflineSaleMapping,
  type OfflineSavedMappingDTO,
  type OfflineSettingsDTO,
  type OfflineSettingsInput,
} from "@ashniva/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, RefreshCw, Sheet, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { useWorkspace } from "@/components/app/workspace-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { Switch } from "@/components/ui/switch";
import { api, errorMessage } from "@/lib/api";
import { dateTime, timeAgo } from "@/lib/format";
import { useCampaigns } from "@/lib/queries";
import { cn } from "@/lib/utils";

/** What matched sales change, sending to Meta / Google, and coupon codes. */
export function OfflineSettingsCard() {
  const { workspace, can } = useWorkspace();
  const manage = can("integrations:manage");
  const qc = useQueryClient();
  const key = ["offline-settings", workspace.id];
  const settings = useQuery({ queryKey: key, queryFn: () => api<OfflineSettingsDTO>(`/workspaces/${workspace.id}/offline-sales/settings`) });
  const save = useMutation({
    mutationFn: (body: OfflineSettingsInput) => api<OfflineSettingsDTO>(`/workspaces/${workspace.id}/offline-sales/settings`, { method: "PATCH", body }),
    onSuccess: (s) => {
      qc.setQueryData(key, s);
      toast.success("Saved.");
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const s = settings.data;
  if (!s) return null;
  const disabled = !manage || save.isPending;
  const toggle = (k: ToggleKey, off = false) => ({ checked: s[k], disabled: disabled || off, onChange: (v: boolean) => save.mutate({ [k]: v }) });
  return (
    <SectionCard rise title="What happens to matched sales" description={manage ? undefined : "Only owners and admins can change these."}>
      <div className="space-y-4">
        <Toggle {...toggle("updateLeads")} title="Mark the lead Won and add the sale to its value" body="Lead ROI, the attribution reports and your CRM see the sale. The lead's own Won conversion goes out as usual." />
        <Toggle
          {...toggle("sendConversions")}
          title="Send sales to Meta and Google"
          body={
            <>
              Each sale goes as a Purchase with its value: Meta as a store (physical_store) event up to 62 days old, Google on the click id, or on the hashed email / phone when consent is confirmed.{" "}
              {s.destinations.length ? `On for: ${s.destinations.map((d) => PLATFORM_INFO[d].name).join(", ")}.` : <>No destination is on yet: <Link className="underline" href={`/w/${workspace.id}/conversions`}>set up Conversions</Link>.</>}
            </>
          }
        />
        <Toggle {...toggle("sendUnmatched", !s.sendConversions)} title="Also send sales that matched nothing" body="By the customer's hashed email and phone, so Meta and Google can match them to ad viewers themselves." />
        <Coupons value={s.couponCampaigns} disabled={disabled} onSave={(couponCampaigns) => save.mutate({ couponCampaigns })} />
      </div>
    </SectionCard>
  );
}

type ToggleKey = "updateLeads" | "sendConversions" | "sendUnmatched";

function Toggle({ checked, disabled, onChange, title, body }: { checked: boolean; disabled: boolean; onChange: (v: boolean) => void; title: string; body: React.ReactNode }) {
  return (
    <label className={cn("flex items-start gap-3", disabled && "opacity-70")}>
      <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} aria-label={title} />
      <span className="text-sm">
        <span className="font-semibold">{title}</span>
        <span className="block text-muted-foreground">{body}</span>
      </span>
    </label>
  );
}

function Coupons({ value, disabled, onSave }: { value: Record<string, string>; disabled: boolean; onSave: (v: Record<string, string>) => void }) {
  const { workspace } = useWorkspace();
  const campaigns = useCampaigns(workspace.id, {});
  const [rows, setRows] = useState(() => Object.entries(value).map(([code, campaignId]) => ({ code, campaignId })));
  const list = (campaigns.data?.campaigns ?? []).filter((c) => c.platform !== "SHOPIFY");
  return (
    <div className="space-y-2 border-t pt-4">
      <div className="text-sm font-semibold">Coupon codes</div>
      <p className="text-sm text-muted-foreground">A sale with a linked code is credited to that campaign when nothing else ties it to an ad. Shopify discount-code links count too.</p>
      {rows.map((r, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2">
          <Input className="w-40 uppercase" placeholder="CODE" value={r.code} disabled={disabled} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, code: e.target.value } : x)))} aria-label="Coupon code" />
          <select className="h-9 min-w-56 rounded-md border bg-background px-2 text-sm" value={r.campaignId} disabled={disabled} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, campaignId: e.target.value } : x)))} aria-label="Campaign">
            <option value="">Choose a campaign</option>
            {list.map((c) => <option key={c.id} value={c.id}>{PLATFORM_INFO[c.platform].name} · {c.name}</option>)}
          </select>
          <Button variant="ghost" size="icon" disabled={disabled} onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label="Remove code"><Trash2 /></Button>
        </div>
      ))}
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={disabled} onClick={() => setRows([...rows, { code: "", campaignId: "" }])}><Plus /> Add code</Button>
        <Button size="sm" disabled={disabled || !rows.every((r) => r.code.trim() && r.campaignId)} onClick={() => onSave(Object.fromEntries(rows.map((r) => [r.code.trim().toUpperCase(), r.campaignId])))}>Save codes</Button>
      </div>
    </div>
  );
}

/** Saved mappings, and Google Sheets pulled on a schedule. */
export function SheetsCard({ onImported }: { onImported: () => void }) {
  const { workspace, can } = useWorkspace();
  const manage = can("leads:manage");
  const base = `/workspaces/${workspace.id}/offline-sales`;
  const qc = useQueryClient();
  const key = ["offline-mappings", workspace.id];
  const list = useQuery({ queryKey: key, queryFn: () => api<OfflineSavedMappingDTO[]>(`${base}/mappings`) });
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const [adding, setAdding] = useState(false);
  const pull = useMutation({
    mutationFn: (id: string) => api<OfflineImportResultDTO>(`${base}/mappings/${id}/pull`, { method: "POST" }),
    onSuccess: (r) => {
      toast.success(`${r.created} new sales from the sheet.`);
      void refresh();
      onImported();
    },
    onError: (err) => {
      toast.error(errorMessage(err));
      void refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`${base}/mappings/${id}`, { method: "DELETE" }),
    onSuccess: () => void refresh(),
    onError: (err) => toast.error(errorMessage(err)),
  });
  return (
    <SectionCard rise title="Saved mappings and Google Sheets" description="A sheet shared as “Anyone with the link can view” is read on its schedule; only new order numbers are added." action={manage && !adding && <Button size="sm" variant="outline" onClick={() => setAdding(true)}><Sheet /> Add a Google Sheet</Button>}>
      {adding && <SheetForm onDone={() => (setAdding(false), void refresh())} />}
      {(list.data ?? []).length === 0 && !adding ? (
        <p className="text-sm text-muted-foreground">No saved mappings yet. Save one while importing a file, or add a Google Sheet.</p>
      ) : (
        <div className="divide-y">
          {(list.data ?? []).map((m) => (
            <div key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0 text-sm">
                <div className="font-semibold">{m.name}</div>
                <div className="text-xs text-muted-foreground">
                  {m.sheetUrl ? (m.sheetEveryHours ? `Google Sheet · every ${m.sheetEveryHours} hours` : "Google Sheet · pulled by hand") : "File mapping"}
                  {m.sheetLastAt && ` · last read ${timeAgo(m.sheetLastAt)}`}
                  {m.sheetNextAt && m.sheetEveryHours > 0 && ` · next ${dateTime(m.sheetNextAt)}`}
                </div>
                {m.sheetLastError && <div className="text-xs text-destructive">{m.sheetLastError}</div>}
              </div>
              {manage && (
                <div className="flex gap-2">
                  {m.sheetUrl && (
                    <Button size="sm" variant="outline" onClick={() => pull.mutate(m.id)} disabled={pull.isPending}>
                      {pull.isPending && pull.variables === m.id ? <Loader2 className="animate-spin" /> : <RefreshCw />} Pull now
                    </Button>
                  )}
                  <Button size="icon" variant="ghost" onClick={() => remove.mutate(m.id)} aria-label={`Delete ${m.name}`}><Trash2 /></Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </SectionCard>
  );
}

function SheetForm({ onDone }: { onDone: () => void }) {
  const { workspace } = useWorkspace();
  const base = `/workspaces/${workspace.id}/offline-sales`;
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [every, setEvery] = useState<0 | 6 | 12 | 24>(24);
  const [cols, setCols] = useState<OfflineParseDTO | null>(null);
  const [mapping, setMapping] = useState<OfflineSaleMapping>({});
  const read = useMutation({
    mutationFn: () => api<OfflineParseDTO>(`${base}/sheet-columns`, { method: "POST", body: { url } }),
    onSuccess: (p) => {
      setCols(p);
      setMapping(p.suggested);
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const save = useMutation({
    mutationFn: () => api(`${base}/mappings`, { method: "POST", body: { name, mapping, sheetUrl: url, sheetEveryHours: every } }),
    onSuccess: () => {
      toast.success("Sheet saved. It will be read shortly.");
      onDone();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  return (
    <div className="mb-4 space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm"><span className="font-semibold">Name</span><Input className="w-48" value={name} onChange={(e) => setName(e.target.value)} placeholder="Store sales sheet" maxLength={60} /></label>
        <label className="grid flex-1 gap-1 text-sm"><span className="font-semibold">Sheet link</span><Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" /></label>
        <Button variant="outline" onClick={() => read.mutate()} disabled={!url.trim() || read.isPending}>{read.isPending && <Loader2 className="animate-spin" />} Read columns</Button>
      </div>
      {cols && (
        <>
          <div className="grid gap-x-6 gap-y-2 md:grid-cols-3">
            {OFFLINE_SALE_FIELDS.map((f) => (
              <label key={f} className="grid gap-1 text-sm">
                <span className="font-semibold">{OFFLINE_SALE_FIELD_INFO[f].label}{OFFLINE_SALE_FIELD_INFO[f].required && <span className="text-destructive"> *</span>}</span>
                <select className="h-9 rounded-md border bg-background px-2 text-sm" value={mapping[f] ?? ""} onChange={(e) => setMapping({ ...mapping, [f]: e.target.value || undefined })} aria-label={`Sheet ${OFFLINE_SALE_FIELD_INFO[f].label}`}>
                  <option value="">Not in this sheet</option>
                  {cols.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                </select>
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="grid gap-1 text-sm">
              <span className="font-semibold">Read it</span>
              <select className="h-9 rounded-md border bg-background px-2 text-sm" value={every} onChange={(e) => setEvery(Number(e.target.value) as 0 | 6 | 12 | 24)} aria-label="Schedule">
                <option value={6}>Every 6 hours</option>
                <option value={12}>Every 12 hours</option>
                <option value={24}>Every day</option>
                <option value={0}>Only when I pull it</option>
              </select>
            </label>
            <Button onClick={() => save.mutate()} disabled={!name.trim() || !mapping.orderId || !mapping.orderedAt || !mapping.amount || save.isPending}>{save.isPending && <Loader2 className="animate-spin" />} Save sheet</Button>
            <Button variant="ghost" onClick={onDone}>Cancel</Button>
          </div>
        </>
      )}
    </div>
  );
}

export function ImportHistory() {
  const { workspace } = useWorkspace();
  const list = useQuery({ queryKey: ["offline-imports", workspace.id], queryFn: () => api<OfflineImportDTO[]>(`/workspaces/${workspace.id}/offline-sales/imports`) });
  if (!list.data?.length) return null;
  return (
    <SectionCard flush rise title="Recent imports">
      <div className="overflow-x-auto">
        <table className="soft-table w-full text-sm">
          <thead><tr><th className="pl-5!">When</th><th>From</th><th className="text-right">Rows</th><th className="text-right">Imported</th><th className="text-right">Matched</th><th className="pr-5! text-right">Skipped</th></tr></thead>
          <tbody>
            {list.data.map((i) => (
              <tr key={i.id}>
                <td className="pl-5! whitespace-nowrap">{dateTime(i.createdAt)}</td>
                <td className="max-w-64 truncate">{i.fileName ?? i.source} <span className="text-xs text-muted-foreground">({i.source})</span></td>
                <td className="text-right tabular-nums">{i.rows}</td>
                <td className="text-right tabular-nums">{i.created}</td>
                <td className="text-right tabular-nums">{i.matched}</td>
                <td className="pr-5! text-right tabular-nums">{i.duplicates + i.invalid}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SectionCard>
  );
}
