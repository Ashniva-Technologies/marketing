"use client";

import {
  applyConvention,
  buildConventionUrl,
  checkConvention,
  finalUrlSuffix,
  googleTrackingTemplate,
  QR_ERROR_LEVELS,
  QR_PRINT_SIZES,
  UTM_FIELDS,
  UTM_PRESETS,
  UTM_SEPARATORS,
  type QrErrorLevel,
  type ShortLinkBulkResultDTO,
  type ShortLinkCreateInput,
  type ShortLinkDTO,
  type ShortLinkStatsDTO,
  type UtmAuditDTO,
  type UtmConvention,
  type UtmField,
  type UtmSettingsDTO,
  type UtmSettingsInput,
  type UtmTags,
  type UtmTemplate,
} from "@ashniva/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, Copy, Download, Link2, Loader2, QrCode, RotateCcw, Save, Upload } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useWorkspace } from "@/components/app/workspace-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api, apiUpload, errorMessage } from "@/lib/api";
import { copyText } from "@/lib/clipboard";
import { shortDate, timeAgo } from "@/lib/format";

export function useUtmSettings() {
  const { workspace } = useWorkspace();
  return useQuery({ queryKey: ["utm-settings", workspace.id], queryFn: () => api<UtmSettingsDTO>(`/workspaces/${workspace.id}/utm/settings`) });
}

export function useLinks(kind?: "LINK" | "QR", archived = false) {
  const { workspace } = useWorkspace();
  return useQuery({
    queryKey: ["short-links", workspace.id, kind ?? "all", archived],
    queryFn: () => api<ShortLinkDTO[]>(`/workspaces/${workspace.id}/links`, { query: { kind, archived: archived ? "true" : undefined } }),
  });
}

const copy = async (text: string) => {
  if (await copyText(text)) toast.success("Copied.");
  else toast.error("Couldn't copy.");
};

const FIELD_LABELS: Record<UtmField, string> = { source: "Source", medium: "Medium", campaign: "Campaign", content: "Content", term: "Term" };

function Output({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="space-y-1">
      <div className="text-xs font-semibold tracking-[0.06em] text-muted-foreground uppercase">{label}</div>
      <div className="flex items-start gap-2">
        <code className="min-w-0 flex-1 rounded-md border bg-muted/40 px-2.5 py-2 text-xs break-all">{value}</code>
        <Button variant="outline" size="icon" onClick={() => void copy(value)} aria-label={`Copy ${label}`}><Copy /></Button>
      </div>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Build a tagged address from a template, checked against the workspace's naming rules. */
export function LinkBuilder() {
  const { workspace, can } = useWorkspace();
  const settings = useUtmSettings();
  const qc = useQueryClient();
  const [destination, setDestination] = useState("");
  const [templateId, setTemplateId] = useState("builtin:meta_facebook");
  const [tags, setTags] = useState<UtmTags>(UTM_PRESETS[0]!.tags);
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const s = settings.data;
  const convention: UtmConvention = s?.convention ?? { allowedValues: {}, lowercase: true, separator: "_" };
  const templates: UtmTemplate[] = [...(s?.builtinTemplates ?? []), ...(s?.templates ?? [])];
  const url = destination.trim() ? buildConventionUrl(destination, tags, convention) : null;
  const issues = checkConvention(tags, convention);
  const google = templateId.includes("google") || templateId.includes("microsoft");

  const create = useMutation({
    mutationFn: (kind: "LINK" | "QR") =>
      api<ShortLinkDTO>(`/workspaces/${workspace.id}/links`, { method: "POST", body: { name: name.trim() || tags.campaign || "Link", destination, utm: tags, kind, location: kind === "QR" ? location.trim() || null : null } satisfies Partial<ShortLinkCreateInput> }),
    onSuccess: (l) => {
      toast.success(l.kind === "QR" ? "QR code made. Find it under QR codes." : `Short link made: ${l.shortUrl}`);
      void qc.invalidateQueries({ queryKey: ["short-links", workspace.id] });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const saveTemplate = useMutation({
    mutationFn: () => {
      const t: UtmTemplate = { id: `t${Date.now().toString(36)}`, name: name.trim() || "My template", platform: templateId.replace(/^builtin:/, "") || "custom", tags: { source: tags.source ?? "", medium: tags.medium ?? "", campaign: tags.campaign ?? "", content: tags.content ?? "", term: tags.term ?? "" } };
      return api<UtmSettingsDTO>(`/workspaces/${workspace.id}/utm/settings`, { method: "PUT", body: { templates: [...(s?.templates ?? []), t] } satisfies UtmSettingsInput });
    },
    onSuccess: (next) => {
      qc.setQueryData(["utm-settings", workspace.id], next);
      toast.success("Template saved.");
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  return (
    <SectionCard rise title="Link builder" description="Pick a platform template; its dynamic values ({{campaign.name}}, {campaignid}, {lpurl}) are filled in by the platform when the ad is clicked.">
      <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        <div className="space-y-3">
          <label className="grid gap-1 text-sm"><span className="font-semibold">Page address</span><Input value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="https://acme.com/offer" /></label>
          <label className="grid gap-1 text-sm">
            <span className="font-semibold">Template</span>
            <select
              className="h-9 rounded-md border bg-background px-2 text-sm"
              value={templateId}
              onChange={(e) => {
                setTemplateId(e.target.value);
                const t = templates.find((x) => x.id === e.target.value);
                if (t) setTags(t.tags);
              }}
              aria-label="Template"
            >
              {templates.map((t) => <option key={t.id} value={t.id}>{t.id.startsWith("builtin:") ? t.name : `${t.name} (saved)`}</option>)}
              <option value="custom">Custom</option>
            </select>
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            {UTM_FIELDS.map((f) => {
              const allowed = convention.allowedValues[f] ?? [];
              return (
                <label key={f} className="grid gap-1 text-sm">
                  <span className="font-semibold">utm_{f}</span>
                  <Input list={allowed.length ? `utm-${f}` : undefined} value={tags[f] ?? ""} onChange={(e) => setTags({ ...tags, [f]: e.target.value })} onBlur={() => setTags((t) => ({ ...t, [f]: applyConvention(t[f] ?? "", convention) }))} aria-label={FIELD_LABELS[f]} />
                  {allowed.length > 0 && <datalist id={`utm-${f}`}>{allowed.map((v) => <option key={v} value={v} />)}</datalist>}
                </label>
              );
            })}
          </div>
          {issues.length > 0 && (
            <ul className="space-y-0.5 text-xs text-destructive" data-testid="utm-issues">
              {issues.map((i, n) => <li key={n}>{i.message}</li>)}
            </ul>
          )}
        </div>
        <div className="space-y-4">
          {url ? <Output label="Tagged address" value={url} /> : <p className="text-sm text-muted-foreground">Enter the page address to see the tagged link.</p>}
          {google && <Output label="Google / Microsoft tracking template" value={googleTrackingTemplate(tags, convention)} hint="Paste in the account, campaign or ad's tracking template; {lpurl} becomes the final URL." />}
          <Output label="Final URL suffix" value={finalUrlSuffix(tags, convention)} hint="Google and Microsoft add it to every final URL; Meta: paste it under URL parameters." />
          {can("campaigns:edit") && (
            <div className="space-y-2 border-t pt-4">
              <div className="flex flex-wrap gap-2">
                <Input className="w-52" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name (e.g. Diwali poster)" maxLength={100} aria-label="Link name" />
                <Input className="w-52" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="QR place (e.g. Andheri station)" maxLength={100} aria-label="QR place" />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => create.mutate("LINK")} disabled={!url || create.isPending}><Link2 /> Make short link</Button>
                <Button variant="outline" onClick={() => create.mutate("QR")} disabled={!url || create.isPending}><QrCode /> Make QR code</Button>
                <Button variant="ghost" onClick={() => saveTemplate.mutate()} disabled={saveTemplate.isPending}><Save /> Save as template</Button>
              </div>
              <p className="text-xs text-muted-foreground">Short links go only to this workspace’s own sites ({(s?.autoDomains ?? []).slice(0, 3).join(", ") || "add a tracked site"}{(s?.allowedDomains.length ?? 0) > 0 ? ` and ${s!.allowedDomains.length} allowed domain(s)` : ""}).</p>
            </div>
          )}
        </div>
      </div>
    </SectionCard>
  );
}

/** Short links or QR codes, with clicks (scans), copy, archive, and for QR codes the drawing and downloads. */
export function LinksTable({ kind }: { kind: "LINK" | "QR" }) {
  const { workspace, can } = useWorkspace();
  const [archived, setArchived] = useState(false);
  const list = useLinks(kind, archived);
  const qc = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  const toggle = useMutation({
    mutationFn: (l: ShortLinkDTO) => api(`/workspaces/${workspace.id}/links/${l.id}`, { method: "PATCH", body: { archived: !l.archived } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["short-links", workspace.id] }),
    onError: (err) => toast.error(errorMessage(err)),
  });
  const rows = list.data ?? [];
  return (
    <SectionCard
      flush
      rise
      title={kind === "QR" ? "QR codes" : "Short links"}
      description={kind === "QR" ? "Each scan is counted per code and place, and shows in Site analytics as the Offline channel (utm_medium=qr)." : "Clicks are counted (link previews and bots left out) and the visitor goes to the tagged page."}
      action={<label className="flex items-center gap-2 text-sm"><Switch checked={archived} onCheckedChange={setArchived} aria-label="Show archived" /> Archived</label>}
    >
      {rows.length === 0 ? (
        <p className="px-5 pb-5 text-sm text-muted-foreground">{list.isLoading ? "Loading…" : kind === "QR" ? "No QR codes yet. Make one in the builder." : "No short links yet. Make one in the builder."}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="soft-table w-full text-sm" data-testid={`links-${kind}`}>
            <thead><tr><th className="pl-5!">Name</th>{kind === "QR" && <th>Place</th>}<th>Short address</th><th className="text-right">{kind === "QR" ? "Scans" : "Clicks"}</th><th>Last</th><th className="pr-5! text-right" /></tr></thead>
            <tbody>
              {rows.map((l) => (
                <tr key={l.id}>
                  <td className="max-w-64 pl-5!">
                    <div className="truncate font-semibold">{l.name}</div>
                    <div className="truncate text-xs text-muted-foreground" title={l.targetUrl}>{l.targetUrl}</div>
                    {l.issues.length > 0 && <Badge variant="outline" className="mt-1 text-destructive" title={l.issues.map((i) => i.message).join("\n")}>{l.issues.length} naming issue{l.issues.length > 1 ? "s" : ""}</Badge>}
                  </td>
                  {kind === "QR" && <td>{l.location ?? "—"}</td>}
                  <td className="whitespace-nowrap"><button type="button" className="underline-offset-2 hover:underline" onClick={() => void copy(l.shortUrl)}>{l.shortUrl.replace(/^https?:\/\//, "")}</button></td>
                  <td className="text-right font-semibold tabular-nums">{l.clicks.toLocaleString("en-IN")}</td>
                  <td className="whitespace-nowrap text-muted-foreground">{l.lastClickAt ? timeAgo(l.lastClickAt) : "never"}</td>
                  <td className="pr-5! text-right whitespace-nowrap">
                    {kind === "QR" && <Button variant="outline" size="sm" onClick={() => setOpen(open === l.id ? null : l.id)}><QrCode /> {open === l.id ? "Close" : "Open"}</Button>}{" "}
                    <Button variant="ghost" size="icon" onClick={() => void copy(l.shortUrl)} aria-label={`Copy ${l.name}`}><Copy /></Button>
                    {can("campaigns:edit") && <Button variant="ghost" size="icon" onClick={() => toggle.mutate(l)} aria-label={l.archived ? `Restore ${l.name}` : `Archive ${l.name}`}>{l.archived ? <RotateCcw /> : <Archive />}</Button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <QrPanel linkId={open} />}
    </SectionCard>
  );
}

function QrPanel({ linkId }: { linkId: string }) {
  const { workspace, can } = useWorkspace();
  const base = `/workspaces/${workspace.id}/links/${linkId}`;
  const qc = useQueryClient();
  const stats = useQuery({ queryKey: ["short-link-stats", linkId], queryFn: () => api<ShortLinkStatsDTO>(`${base}/stats`) });
  const [size, setSize] = useState<(typeof QR_PRINT_SIZES)[number]["id"]>("flyer");
  const [v, setV] = useState(0);
  const file = useRef<HTMLInputElement>(null);
  const link = stats.data?.link;
  const refresh = () => {
    setV((x) => x + 1);
    void qc.invalidateQueries({ queryKey: ["short-link-stats", linkId] });
    void qc.invalidateQueries({ queryKey: ["short-links", workspace.id] });
  };
  const save = useMutation({
    mutationFn: (qrOptions: Partial<NonNullable<ShortLinkDTO["qrOptions"]>>) => api(base, { method: "PATCH", body: { qrOptions: { ...link?.qrOptions, ...qrOptions } } }),
    onSuccess: refresh,
    onError: (err) => toast.error(errorMessage(err)),
  });
  const logo = useMutation({
    mutationFn: (f: File) => {
      const body = new FormData();
      body.append("file", f);
      return apiUpload(`${base}/logo`, body);
    },
    onSuccess: refresh,
    onError: (err) => toast.error(errorMessage(err)),
  });
  if (!link?.qrOptions) return <div className="px-5 pb-5 text-sm text-muted-foreground">Loading…</div>;
  const o = link.qrOptions;
  const edit = can("campaigns:edit");
  const max = Math.max(1, ...(stats.data?.days ?? []).map((d) => d.clicks));
  return (
    <div className="grid gap-6 border-t p-5 md:grid-cols-[220px_1fr]" data-testid="qr-panel">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/api${base}/qr.svg?v=${v}`} alt={`QR code for ${link.name}`} className="size-[220px] rounded-md border bg-white" />
      <div className="space-y-4 text-sm">
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1"><span className="font-semibold">Error correction</span>
            <select className="h-9 rounded-md border bg-background px-2" value={o.logo ? "H" : o.errorCorrection} disabled={!edit || o.logo} onChange={(e) => save.mutate({ errorCorrection: e.target.value as QrErrorLevel })} aria-label="Error correction">
              {QR_ERROR_LEVELS.map((l) => <option key={l} value={l}>{l === "L" ? "L (7%)" : l === "M" ? "M (15%)" : l === "Q" ? "Q (25%)" : "H (30%)"}</option>)}
            </select>
          </label>
          <label className="grid gap-1"><span className="font-semibold">Colour</span><input type="color" className="h-9 w-14 rounded-md border" value={o.dark} disabled={!edit} onChange={(e) => save.mutate({ dark: e.target.value })} aria-label="QR colour" /></label>
          <label className="grid gap-1"><span className="font-semibold">Background</span><input type="color" className="h-9 w-14 rounded-md border" value={o.light} disabled={!edit} onChange={(e) => save.mutate({ light: e.target.value })} aria-label="QR background" /></label>
          {edit && (
            <>
              <input ref={file} type="file" accept="image/png,image/jpeg" className="sr-only" aria-label="Logo file" onChange={(e) => e.target.files?.[0] && logo.mutate(e.target.files[0])} />
              <Button variant="outline" size="sm" onClick={() => file.current?.click()} disabled={logo.isPending}>{logo.isPending ? <Loader2 className="animate-spin" /> : <Upload />} {link.hasLogo ? "Replace logo" : "Logo in the middle"}</Button>
              {link.hasLogo && <label className="flex items-center gap-2"><Switch checked={o.logo} onCheckedChange={(logo) => save.mutate({ logo })} aria-label="Show logo" /> Show logo</label>}
            </>
          )}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1"><span className="font-semibold">Print size</span>
            <select className="h-9 rounded-md border bg-background px-2" value={size} onChange={(e) => setSize(e.target.value as typeof size)} aria-label="Print size">
              {QR_PRINT_SIZES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </label>
          <Button asChild variant="outline" size="sm"><a href={`/api${base}/qr.png?size=${size}&download=1`}><Download /> PNG</a></Button>
          <Button asChild variant="outline" size="sm"><a href={`/api${base}/qr.svg?download=1`}><Download /> SVG (any size)</a></Button>
        </div>
        <p className="text-xs text-muted-foreground">Print at least 2 cm wide; people scan from about 10 times the code’s width. Test a printed proof before a big run.</p>
        <div>
          <div className="mb-1 font-semibold">Scans, last 90 days · {link.clicks.toLocaleString("en-IN")} in all</div>
          <div className="flex h-16 items-end gap-0.5" aria-label="Scans per day">
            {(stats.data?.days ?? []).map((d) => <span key={d.date} title={`${shortDate(d.date)}: ${d.clicks}`} className="w-1.5 rounded-sm bg-primary" style={{ height: `${Math.max(6, (d.clicks / max) * 100)}%` }} />)}
            {!stats.data?.days.length && <span className="text-xs text-muted-foreground">No scans yet.</span>}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Naming rules (allowed values, lower case, separator) and where links may redirect. */
export function RulesCard() {
  const { workspace, can } = useWorkspace();
  const settings = useUtmSettings();
  const qc = useQueryClient();
  const s = settings.data;
  const [draft, setDraft] = useState<{ values: Record<UtmField, string>; lowercase: boolean; separator: UtmConvention["separator"]; domains: string } | null>(null);
  const current = useMemo(
    () => draft ?? (s ? { values: Object.fromEntries(UTM_FIELDS.map((f) => [f, (s.convention.allowedValues[f] ?? []).join(", ")])) as Record<UtmField, string>, lowercase: s.convention.lowercase, separator: s.convention.separator, domains: s.allowedDomains.join("\n") } : null),
    [draft, s],
  );
  const save = useMutation({
    mutationFn: () => {
      const c = current!;
      const allowedValues = Object.fromEntries(UTM_FIELDS.map((f) => [f, c.values[f].split(",").map((x) => x.trim()).filter(Boolean)]));
      return api<UtmSettingsDTO>(`/workspaces/${workspace.id}/utm/settings`, {
        method: "PUT",
        body: { convention: { allowedValues, lowercase: c.lowercase, separator: c.separator }, ...(can("integrations:manage") ? { allowedDomains: c.domains.split(/[\s,]+/).filter(Boolean) } : {}) } satisfies UtmSettingsInput,
      });
    },
    onSuccess: (next) => {
      qc.setQueryData(["utm-settings", workspace.id], next);
      setDraft(null);
      toast.success("Rules saved.");
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  if (!current || !s) return null;
  const edit = can("campaigns:edit");
  const set = (patch: Partial<typeof current>) => setDraft({ ...current, ...patch });
  return (
    <SectionCard rise title="Naming rules" description="Every link made here is cleaned to these rules, and live ads are checked against them. Leave a field empty to allow any value.">
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-3">
          {UTM_FIELDS.map((f) => (
            <label key={f} className="grid gap-1 text-sm"><span className="font-semibold">Allowed utm_{f}</span><Input value={current.values[f]} disabled={!edit} onChange={(e) => set({ values: { ...current.values, [f]: e.target.value } })} placeholder={f === "medium" ? "cpc, paid_social, qr, email" : "any"} /></label>
          ))}
          <div className="flex flex-wrap items-center gap-5 text-sm">
            <label className="flex items-center gap-2"><Switch checked={current.lowercase} disabled={!edit} onCheckedChange={(lowercase) => set({ lowercase })} aria-label="Lower case only" /> Lower case only</label>
            <label className="flex items-center gap-2">Word separator
              <select className="h-9 rounded-md border bg-background px-2" value={current.separator} disabled={!edit} onChange={(e) => set({ separator: e.target.value as UtmConvention["separator"] })} aria-label="Separator">
                {UTM_SEPARATORS.map((x) => <option key={x} value={x}>{x === "_" ? "_ underscore" : x === "-" ? "- hyphen" : ". dot"}</option>)}
              </select>
            </label>
          </div>
        </div>
        <div className="space-y-2 text-sm">
          <div className="font-semibold">Where links may go</div>
          <p className="text-muted-foreground">Always allowed: {s.autoDomains.join(", ") || "none yet (add a tracked site in Site analytics)"}.</p>
          <label className="grid gap-1"><span className="font-semibold">Also allowed (one domain per line)</span>
            <Textarea rows={5} value={current.domains} disabled={!can("integrations:manage")} onChange={(e) => set({ domains: e.target.value })} placeholder="booking.partner.com" />
          </label>
          <p className="text-xs text-muted-foreground">Only owners and admins change this list. Subdomains are included. Links to anywhere else are refused, so a short link can’t be misused to send people to another site.</p>
          {s.shortDomains.length > 0 && <p className="text-xs text-muted-foreground">Short links can also use your portal domain{s.shortDomains.length > 1 ? "s" : ""}: {s.shortDomains.join(", ")}.</p>}
        </div>
      </div>
      {edit && <div className="mt-4 flex gap-2"><Button onClick={() => save.mutate()} disabled={!draft || save.isPending}>{save.isPending && <Loader2 className="animate-spin" />} Save rules</Button>{draft && <Button variant="ghost" onClick={() => setDraft(null)}>Discard</Button>}</div>}
    </SectionCard>
  );
}

/** Live ads whose final URL is missing, broken, untagged or against the rules. */
export function AuditCard() {
  const { workspace } = useWorkspace();
  const audit = useQuery({ queryKey: ["utm-audit", workspace.id], queryFn: () => api<UtmAuditDTO>(`/workspaces/${workspace.id}/utm/audit`) });
  const d = audit.data;
  return (
    <SectionCard flush rise title="Check live ads" description={d ? `${d.adsChecked} live ads checked · ${d.rows.length} need attention` : "Checking…"}>
      {d && d.rows.length === 0 ? (
        <p className="px-5 pb-5 text-sm text-muted-foreground">Every live ad’s address is tagged and follows your rules.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="soft-table w-full text-sm" data-testid="utm-audit">
            <thead><tr><th className="pl-5!">Ad</th><th>Address</th><th className="pr-5!">What to fix</th></tr></thead>
            <tbody>
              {(d?.rows ?? []).map((r) => (
                <tr key={r.adId}>
                  <td className="max-w-56 pl-5!"><div className="truncate font-semibold">{r.adName}</div><div className="truncate text-xs text-muted-foreground">{r.platform} · {r.campaignName}</div></td>
                  <td className="max-w-72 truncate text-xs" title={r.finalUrl ?? ""}>{r.finalUrl ?? "—"}</td>
                  <td className="pr-5!"><ul className="list-disc space-y-0.5 pl-4 text-xs">{r.problems.map((p, i) => <li key={i}>{p}</li>)}</ul></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SectionCard>
  );
}

/** Many links or QR codes at once from CSV. */
export function BulkCard() {
  const { workspace, can } = useWorkspace();
  const qc = useQueryClient();
  const [csv, setCsv] = useState("name,destination,source,medium,campaign,content,kind,location\nDiwali poster,https://acme.com/diwali,offline,qr,diwali_2026,,QR,Andheri station\n");
  const run = useMutation({
    mutationFn: () => api<ShortLinkBulkResultDTO>(`/workspaces/${workspace.id}/links/bulk`, { method: "POST", body: { csv } }),
    onSuccess: (r) => {
      toast[r.errors.length ? "warning" : "success"](`${r.created} made${r.errors.length ? `, ${r.errors.length} rows skipped` : ""}.`);
      void qc.invalidateQueries({ queryKey: ["short-links", workspace.id] });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  if (!can("campaigns:edit")) return null;
  return (
    <SectionCard rise title="Bulk create from CSV" description="Columns: name, destination, source, medium, campaign, content, term, kind (LINK or QR), location, code. Up to 500 rows.">
      <Textarea rows={6} className="font-mono text-xs" value={csv} onChange={(e) => setCsv(e.target.value)} aria-label="CSV" />
      <div className="mt-3 flex items-center gap-3">
        <Button onClick={() => run.mutate()} disabled={!csv.trim() || run.isPending}>{run.isPending && <Loader2 className="animate-spin" />} Create</Button>
        {run.data?.errors.length ? <span className="text-xs text-destructive">{run.data.errors.slice(0, 3).map((e) => `Row ${e.row}: ${e.message}`).join(" · ")}</span> : null}
      </div>
    </SectionCard>
  );
}
