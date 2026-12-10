"use client";

import {
  DATE_FORMATS,
  OFFLINE_MATCH_LABELS,
  OFFLINE_SALE_FIELD_INFO,
  OFFLINE_SALE_FIELDS,
  type OfflineImportResultDTO,
  type OfflineParseDTO,
  type OfflinePreviewDTO,
  type OfflineSaleMapping,
  type OfflineSavedMappingDTO,
  type SaleDateFormat,
} from "@ashniva/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileUp, Loader2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { useWorkspace } from "@/components/app/workspace-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { api, apiUpload, errorMessage } from "@/lib/api";
import { dateTime, money } from "@/lib/format";

const DATE_FORMAT_LABELS: Record<SaleDateFormat, string> = { auto: "Detect (day first)", dmy: "Day/Month/Year", mdy: "Month/Day/Year", ymd: "Year-Month-Day" };

type Step = "pick" | "map" | "preview" | "done";

/** Upload → map columns → preview → import. */
export function ImportFlow({ onImported }: { onImported: () => void }) {
  const { workspace } = useWorkspace();
  const base = `/workspaces/${workspace.id}/offline-sales`;
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<OfflineParseDTO | null>(null);
  const [mapping, setMapping] = useState<OfflineSaleMapping>({});
  const [dateFormat, setDateFormat] = useState<SaleDateFormat>("auto");
  const [saveAs, setSaveAs] = useState("");
  const [preview, setPreview] = useState<OfflinePreviewDTO | null>(null);
  const [result, setResult] = useState<OfflineImportResultDTO | null>(null);
  const [step, setStep] = useState<Step>("pick");
  const mappings = useQuery({ queryKey: ["offline-mappings", workspace.id], queryFn: () => api<OfflineSavedMappingDTO[]>(`${base}/mappings`) });

  const form = (withOptions: boolean) => {
    const f = new FormData();
    f.append("file", file!);
    if (withOptions) f.append("options", JSON.stringify({ mapping, dateFormat, ...(saveAs.trim() ? { saveAs: saveAs.trim() } : {}) }));
    return f;
  };
  const parse = useMutation({
    mutationFn: (f: File) => {
      const body = new FormData();
      body.append("file", f);
      return apiUpload<OfflineParseDTO>(`${base}/parse`, body);
    },
    onSuccess: (p) => {
      setParsed(p);
      // A saved mapping whose columns are all in this file wins over the guess.
      const saved = (mappings.data ?? []).find((m) => Object.values(m.mapping).every((h) => !h || p.headers.includes(h)) && m.mapping.orderId);
      setMapping(saved ? saved.mapping : p.suggested);
      if (saved) {
        setDateFormat(saved.dateFormat);
        toast.info(`Using the saved mapping "${saved.name}".`);
      }
      setStep("map");
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const check = useMutation({
    mutationFn: () => apiUpload<OfflinePreviewDTO>(`${base}/preview`, form(true)),
    onSuccess: (p) => {
      setPreview(p);
      setStep("preview");
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const run = useMutation({
    mutationFn: () => apiUpload<OfflineImportResultDTO>(`${base}/import`, form(true)),
    onSuccess: (r) => {
      setResult(r);
      setStep("done");
      toast.success(`${r.created} sales imported.`);
      void qc.invalidateQueries({ queryKey: ["offline-mappings", workspace.id] });
      onImported();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const reset = () => {
    setFile(null);
    setParsed(null);
    setPreview(null);
    setResult(null);
    setSaveAs("");
    setStep("pick");
    if (input.current) input.current.value = "";
  };
  const ready = Boolean(mapping.orderId && mapping.orderedAt && mapping.amount);

  return (
    <SectionCard rise title="Import sales" description="A CSV or Excel export from your store, POS or billing software. The same order number is never imported twice." action={step !== "pick" && <Button variant="ghost" size="sm" onClick={reset}>Start over</Button>}>
      {step === "pick" && (
        <div className="flex flex-col items-start gap-3">
          <input
            ref={input}
            type="file"
            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            aria-label="Sales file"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              setFile(f);
              parse.mutate(f);
            }}
          />
          <Button onClick={() => input.current?.click()} disabled={parse.isPending}>
            {parse.isPending ? <Loader2 className="animate-spin" /> : <FileUp />} Choose a file
          </Button>
          <p className="text-xs text-muted-foreground">Up to 20,000 rows or 10 MB. Emails and phones are used only to match and kept as one-way hashes.</p>
        </div>
      )}

      {step === "map" && parsed && (
        <div className="space-y-5">
          <p className="text-sm text-muted-foreground">
            <span className="font-semibold text-foreground">{parsed.fileName}</span> · {parsed.rows.toLocaleString("en-IN")} rows · {parsed.headers.length} columns
          </p>
          <div className="grid gap-x-6 gap-y-3 md:grid-cols-2">
            {OFFLINE_SALE_FIELDS.map((f) => (
              <label key={f} className="grid gap-1 text-sm">
                <span className="font-semibold">
                  {OFFLINE_SALE_FIELD_INFO[f].label}
                  {OFFLINE_SALE_FIELD_INFO[f].required && <span className="text-destructive"> *</span>}
                </span>
                <select
                  className="h-9 rounded-md border bg-background px-2 text-sm"
                  value={mapping[f] ?? ""}
                  onChange={(e) => setMapping({ ...mapping, [f]: e.target.value || undefined })}
                  aria-label={OFFLINE_SALE_FIELD_INFO[f].label}
                >
                  <option value="">Not in this file</option>
                  {parsed.headers.map((h) => (
                    <option key={h} value={h}>{h}{parsed.sample[0]?.[h] ? ` (e.g. ${parsed.sample[0][h]!.slice(0, 24)})` : ""}</option>
                  ))}
                </select>
                <span className="text-xs text-muted-foreground">{OFFLINE_SALE_FIELD_INFO[f].hint}</span>
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-4">
            <label className="grid gap-1 text-sm">
              <span className="font-semibold">Date format</span>
              <select className="h-9 rounded-md border bg-background px-2 text-sm" value={dateFormat} onChange={(e) => setDateFormat(e.target.value as SaleDateFormat)} aria-label="Date format">
                {DATE_FORMATS.map((d) => <option key={d} value={d}>{DATE_FORMAT_LABELS[d]}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              <span className="font-semibold">Save this mapping as (optional)</span>
              <Input className="w-64" placeholder="e.g. POS export" value={saveAs} onChange={(e) => setSaveAs(e.target.value)} maxLength={60} />
            </label>
            <Button onClick={() => check.mutate()} disabled={!ready || check.isPending}>
              {check.isPending && <Loader2 className="animate-spin" />} Check the rows
            </Button>
          </div>
        </div>
      )}

      {step === "preview" && preview && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-5" data-testid="offline-preview-counts">
            <Count label="Rows" value={preview.rows} />
            <Count label="Will import" value={preview.valid} />
            <Count label="Duplicates" value={preview.duplicates} />
            <Count label="Problems" value={preview.invalid} />
            <Count label="Matched (first 50)" value={preview.matched} />
          </div>
          <div className="overflow-x-auto">
            <table className="soft-table w-full text-sm">
              <thead>
                <tr><th>Row</th><th>Order</th><th>Date</th><th className="text-right">Amount</th><th>Match</th><th>Lead / campaign</th></tr>
              </thead>
              <tbody>
                {preview.preview.map((r) => (
                  <tr key={r.row} className={r.error || r.duplicate ? "text-muted-foreground" : undefined}>
                    <td className="tabular-nums">{r.row}</td>
                    <td>{r.orderId ?? "—"}</td>
                    <td className="whitespace-nowrap">{r.orderedAt ? dateTime(r.orderedAt) : "—"}</td>
                    <td className="text-right tabular-nums">{r.amount != null ? money(r.amount, r.currency ?? workspace.currency) : "—"}</td>
                    <td>
                      {r.error ? <span className="text-destructive">{r.error}</span> : r.duplicate ? "Already imported" : r.matchedBy ? <Badge variant="secondary">{OFFLINE_MATCH_LABELS[r.matchedBy]} · {r.confidence}%</Badge> : "Not matched"}
                    </td>
                    <td className="max-w-64 truncate">{[r.leadName, r.campaignName].filter(Boolean).join(" · ") || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex gap-2">
            <Button onClick={() => run.mutate()} disabled={run.isPending || preview.valid === 0}>
              {run.isPending ? <Loader2 className="animate-spin" /> : <Upload />} Import {preview.valid.toLocaleString("en-IN")} sales
            </Button>
            <Button variant="outline" onClick={() => setStep("map")}>Change columns</Button>
          </div>
        </div>
      )}

      {step === "done" && result && (
        <div className="space-y-3" data-testid="offline-import-result">
          <div className="grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-5">
            <Count label="Imported" value={result.created} />
            <Count label="Matched" value={result.matched} />
            <Count label="Leads marked Won" value={result.leadsWon} />
            <Count label="Sent to ad platforms" value={result.conversionsQueued} />
            <Count label="Skipped" value={result.duplicates + result.invalid} />
          </div>
          {result.errors.length > 0 && (
            <ul className="list-disc space-y-0.5 pl-5 text-sm text-muted-foreground">
              {result.errors.slice(0, 10).map((e) => <li key={e.row}>Row {e.row}: {e.message}</li>)}
            </ul>
          )}
        </div>
      )}
    </SectionCard>
  );
}

function Count({ label, value }: { label: string; value: number }) {
  return (
    <div className="border-t-2 border-foreground pt-2">
      <div className="text-[0.6875rem] font-semibold tracking-[0.08em] text-muted-foreground uppercase">{label}</div>
      <div className="text-xl font-bold tabular-nums">{value.toLocaleString("en-IN")}</div>
    </div>
  );
}
