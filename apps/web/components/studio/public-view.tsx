"use client";

import { PRESET_TITLES, REPORT_PRESETS, resolveReportPreset, type PublicDashboardDTO, type PublicDashboardMetaDTO, type ReportPreset, type StudioResult, type StudioWidget } from "@ashniva/shared";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { Download, FileX, Lock } from "lucide-react";
import { useEffect, useState } from "react";
import { EmptyState } from "@/components/app/states";
import { PasswordInput } from "@/components/password-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { localToday } from "@/lib/date-range";
import { encodeControls, type Controls } from "@/lib/studio-queries";
import { cn } from "@/lib/utils";
import { PlatformControl, StaticGrid } from "./viewer";
import { DataContext, type DataHook } from "./widgets/widget-frame";
import { MetaProvider, ViewerFooter, WidgetToolsContext, type WidgetTools } from "./widgets/widget-tools";

class PublicError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Plain fetch: the shared `api` helper sends people to /login on a 401, and a locked link answers 401 by design. */
async function pub<T>(token: string, path: string, pass: string | null, init?: RequestInit & { query?: Record<string, string | number | undefined> }): Promise<T> {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(init?.query ?? {})) if (v !== undefined && v !== "") q.set(k, String(v));
  const res = await fetch(`/api/public/dashboards/${encodeURIComponent(token)}${path}${q.size ? `?${q}` : ""}`, { ...init, headers: { ...(pass ? { "x-share-pass": pass } : {}), ...(init?.body ? { "Content-Type": "application/json" } : {}) } });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new PublicError(res.status, (data as { error?: { message?: string } } | null)?.error?.message ?? "Something went wrong.");
  return data as T;
}

const passKey = (t: string) => `dash-pass:${t}`;

function Unlock({ token, meta, onPass }: { token: string; meta: PublicDashboardMetaDTO; onPass: (p: string) => void }) {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const askCode = async () => {
    setBusy(true);
    setErr(null);
    try {
      await pub(token, "/code", null, { method: "POST", body: JSON.stringify({ email: email.trim() }) });
      setSent(true);
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="mx-auto mt-24 w-full max-w-sm space-y-4 rounded-xl border bg-card p-6"
      onSubmit={async (e) => {
        e.preventDefault();
        if (meta.requiresEmail && !sent) return void askCode();
        setBusy(true);
        setErr(null);
        try {
          const r = await pub<{ pass: string }>(token, "/unlock", null, { method: "POST", body: JSON.stringify({ ...(meta.requiresPassword ? { password: pw } : {}), ...(meta.requiresEmail ? { email: email.trim(), code: code.trim() } : {}) }) });
          sessionStorage.setItem(passKey(token), r.pass);
          onPass(r.pass);
        } catch (x) {
          setErr((x as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="flex items-center gap-2 text-sm font-semibold"><Lock className="size-4" /> {meta.name}</div>
      <p className="text-sm text-muted-foreground">{meta.requiresEmail ? (sent ? "If that address was invited, a 6-digit code is in its inbox." : "Enter the email address this was shared with.") : "This dashboard is protected. Enter the password you were given."}</p>
      {meta.requiresEmail && <Input type="email" autoFocus required aria-label="Email" placeholder="you@company.com" value={email} disabled={sent} onChange={(e) => setEmail(e.target.value)} />}
      {meta.requiresEmail && sent && <Input inputMode="numeric" autoFocus aria-label="Code" placeholder="6-digit code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} />}
      {meta.requiresPassword && (!meta.requiresEmail || sent) && <PasswordInput value={pw} onChange={(e) => setPw(e.target.value)} aria-label="Password" />}
      {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
      <Button type="submit" className="w-full" disabled={busy || (meta.requiresEmail ? !email || (sent && (code.length < 6 || (meta.requiresPassword && !pw))) : !pw)}>{meta.requiresEmail && !sent ? "Send me a code" : "Open dashboard"}</Button>
    </form>
  );
}

/** A dashboard behind a public link or an embed. `embed` drops the page chrome so it sits cleanly in someone else's page. */
export function PublicDashboardView({ token, embed, initialPageId, hideFilters }: { token: string; embed?: boolean; initialPageId?: string; hideFilters?: boolean }) {
  const [pass, setPass] = useState<string | null>(() => (typeof window === "undefined" ? null : sessionStorage.getItem(passKey(token))));
  const [preset, setPreset] = useState<ReportPreset | null>(null);
  const [controls, setControls] = useState<Controls>({});
  const [pageId, setPageId] = useState<string | null>(initialPageId ?? null);

  const q = useQuery({
    queryKey: ["public-dash", token, pass, preset],
    queryFn: () => {
      const r = preset ? resolveReportPreset(preset, localToday()) : null;
      return pub<PublicDashboardDTO | PublicDashboardMetaDTO>(token, "", pass, { query: { from: r?.from, to: r?.to } });
    },
    retry: false,
    placeholderData: keepPreviousData,
  });
  const data = q.data;
  const full = data && "doc" in data ? data : null;

  useEffect(() => {
    if (data) document.title = `${data.name} · ${data.branding.name}`;
  }, [data]);
  const range = full?.range;
  const useData: DataHook = (widget, page) =>
    useQuery({
      queryKey: ["public-widget", token, widget.id, range?.from, range?.to, JSON.stringify(controls), page],
      queryFn: () => pub<StudioResult>(token, `/widgets/${widget.id}/data`, pass, { query: { from: range?.from, to: range?.to, page, c: encodeControls(controls) } }),
      enabled: Boolean(range),
      placeholderData: keepPreviousData,
      staleTime: 60_000,
    });

  if (q.isError) {
    return (
      <div className="flex min-h-svh items-center justify-center bg-background px-5">
        <EmptyState className="surface-card w-full max-w-md" icon={FileX} title="This dashboard isn't available" description="The link may have been turned off or may have expired. Ask whoever shared it for a new one." />
      </div>
    );
  }
  if (!data) return <div className="mx-auto max-w-6xl space-y-4 p-6"><Skeleton className="h-10 w-64" /><Skeleton className="h-64 w-full" /></div>;
  if (!full) return <div className="min-h-svh bg-background px-4"><Unlock token={token} meta={data} onPass={setPass} /></div>;

  const page = full.doc.pages.find((p) => p.id === pageId) ?? full.doc.pages[0]!;
  const platform = full.allowFilters && full.doc.controls.items.some((c) => c.kind === "platform");
  const earliest = Date.parse(localToday()) - full.maxLookbackDays * 86_400_000;
  const presets = REPORT_PRESETS.filter((p) => Date.parse(resolveReportPreset(p, localToday()).from) >= earliest);
  const dl = (path: string) => `/api/public/dashboards/${encodeURIComponent(token)}${path}?${new URLSearchParams({ from: full.range.from, to: full.range.to, ...(pass ? { p: pass } : {}), ...(Object.keys(controls).length ? { c: encodeControls(controls)! } : {}) })}`;

  const tools: WidgetTools = { menu: true, csvUrl: (w) => dl(`/widgets/${w}/csv`) };
  const asked = preset ? resolveReportPreset(preset, localToday()) : null;
  const clamped = full.rangePolicy === "within" && asked !== null && (asked.from !== full.range.from || asked.to !== full.range.to);

  return (
    <DataContext.Provider value={useData}>
     <WidgetToolsContext.Provider value={tools}>
      <MetaProvider>
      <div className={cn("min-h-svh", embed ? "bg-transparent" : "bg-background")}>
        {!embed && (
          <header className="border-b bg-card/85" style={{ borderTop: `3px solid ${full.branding.color}` }}>
            <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3.5">
              {full.branding.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={full.branding.logoUrl} alt={full.branding.name} className="max-h-8 max-w-[180px] object-contain" />
              ) : (
                <span className="truncate text-base font-extrabold" style={{ color: full.branding.color }}>{full.branding.name}</span>
              )}
              <Button asChild variant="outline" size="sm"><a href={dl("/pdf")}><Download /> Download PDF</a></Button>
            </div>
          </header>
        )}
        <main className="mx-auto max-w-6xl space-y-4 px-5 py-6">
          <div className="space-y-1">
            <h1 className="type-page-title">{full.name}</h1>
            <p className="text-sm text-muted-foreground">{full.workspaceName} · {full.range.from} to {full.range.to}</p>
          </div>
          {!hideFilters && (full.rangePolicy === "within" || platform) && (
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Dashboard filters">
              {full.rangePolicy === "within" && (
                <Select value={preset ?? full.doc.controls.date.preset} onValueChange={(v) => setPreset(v as ReportPreset)}>
                  <SelectTrigger className="h-9 w-44"><SelectValue /></SelectTrigger>
                  <SelectContent>{presets.map((p) => <SelectItem key={p} value={p}>{PRESET_TITLES[p]}</SelectItem>)}</SelectContent>
                </Select>
              )}
              {platform && <PlatformControl value={controls.platform ?? []} onChange={(v) => setControls({ ...controls, platform: v })} />}
            </div>
          )}
          {clamped && <p role="status" className="text-sm text-muted-foreground">Showing the last {full.maxLookbackDays} days at most.</p>}
          {full.doc.pages.length > 1 && (
            <div role="tablist" className="flex gap-1 overflow-x-auto border-b">
              {full.doc.pages.map((p) => (
                <button key={p.id} role="tab" aria-selected={p.id === page.id} onClick={() => setPageId(p.id)} className={cn("whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium", p.id === page.id ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>
                  {p.title}
                </button>
              ))}
            </div>
          )}
          <StaticGrid widgets={page.widgets.map((w) => (w.type === "custom" ? { ...w, display: { url: "" } } : w)) as StudioWidget[]} />
          <ViewerFooter />
          {full.branding.footer && <p className="pt-4 text-center text-xs text-muted-foreground">{full.branding.footer}</p>}
        </main>
      </div>
      </MetaProvider>
     </WidgetToolsContext.Provider>
    </DataContext.Provider>
  );
}
