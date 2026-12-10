"use client";

import { isEuCountry, type CompetitorAdDTO, type CompetitorDTO, type CompetitorRefreshDTO, type CompetitorsDTO } from "@ashniva/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ExternalLink, Info, Loader2, MoreHorizontal, Pencil, Plus, RefreshCw, Trash2, UserPlus, Users } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState, ErrorState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SectionCard } from "@/components/ui/section-card";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { api, errorMessage } from "@/lib/api";
import { shortDate, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { EditTagsDialog, TagChips } from "./tagged-ads";

const listKey = (ws: string) => ["competitors", ws] as const;
const adsKey = (ws: string, competitorId: string, onlyNew: boolean) => ["competitor-ads", ws, competitorId, onlyNew] as const;

export function Competitors() {
  const { workspace, can } = useWorkspace();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: listKey(workspace.id), queryFn: () => api<CompetitorsDTO>(`/workspaces/${workspace.id}/competitors`) });
  const [form, setForm] = useState<CompetitorDTO | "new" | null>(null);
  const [filter, setFilter] = useState<{ competitorId: string; onlyNew: boolean }>({ competitorId: "", onlyNew: false });
  const canEdit = can("campaigns:edit");
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: listKey(workspace.id) });
    void qc.invalidateQueries({ queryKey: ["competitor-ads", workspace.id] });
  };
  const refresh = useMutation({
    mutationFn: () => api<CompetitorRefreshDTO>(`/workspaces/${workspace.id}/competitors/refresh`, { method: "POST" }),
    onSuccess: (r) => {
      if (r.errors.length) toast.error(r.errors[0]!);
      else toast.success(r.checked ? `Checked ${r.checked} competitors: ${r.found} ads, ${r.newAds} new.` : "No competitor has an EU country to check. Use the Ad Library links.");
      invalidate();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const importOnboarding = useMutation({
    mutationFn: () => api<{ imported: number }>(`/workspaces/${workspace.id}/competitors/import-onboarding`, { method: "POST" }),
    onSuccess: (r) => {
      toast.success(`${r.imported} competitors added from onboarding.`);
      invalidate();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  if (q.isError) return <ErrorState message="Couldn't load competitors." onRetry={() => q.refetch()} />;
  const d = q.data;
  if (!d) return <Skeleton className="h-72 w-full" />;

  return (
    <div className="space-y-6">
      <Coverage setup={d.setup} />

      {d.onboardingSuggestions.length > 0 && canEdit && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-info-soft/40 px-4 py-3 text-sm">
          <span>
            From client onboarding: <strong>{d.onboardingSuggestions.map((s) => s.name).join(", ")}</strong>
          </span>
          <Button size="sm" variant="outline" onClick={() => importOnboarding.mutate()} disabled={importOnboarding.isPending}>
            <UserPlus /> Track them
          </Button>
        </div>
      )}

      <SectionCard
        title="Competitors"
        description="Up to 25 per workspace. Checked once a day; Monday brings a digest of their new ads."
        action={
          canEdit && (
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => refresh.mutate()} disabled={refresh.isPending || d.competitors.length === 0}>
                {refresh.isPending ? <Loader2 className="animate-spin" /> : <RefreshCw />} Check now
              </Button>
              <Button size="sm" onClick={() => setForm("new")}>
                <Plus /> Add competitor
              </Button>
            </div>
          )
        }
        flush
      >
        {d.competitors.length === 0 ? (
          <EmptyState icon={Users} title="No competitors yet" description="Add a competitor with its Facebook Page ID and the countries it advertises in." />
        ) : (
          <ul className="divide-y">
            {d.competitors.map((c) => (
              <li key={c.id} className={cn("grid gap-2 px-5 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center", !c.active && "opacity-60")}>
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" className="text-sm font-semibold hover:underline" onClick={() => setFilter({ competitorId: c.id, onlyNew: false })}>
                      {c.name}
                    </button>
                    {c.newAds > 0 && <Badge variant="success" className="h-5 px-1.5 text-[10px]">{c.newAds} new</Badge>}
                    {c.source === "ONBOARDING" && <Badge variant="outline" className="h-5 px-1.5 text-[10px]">From onboarding</Badge>}
                    {!c.active && <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">Paused</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {c.ads} ads stored · {c.activeAds} running
                    {c.pageIds.length ? ` · Page ${c.pageIds.join(", ")}` : ` · keyword “${c.searchTerms || c.name}”`}
                    {c.lastCheckedAt ? ` · checked ${timeAgo(c.lastCheckedAt)}` : ""}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {c.countries.map((x) => (
                      <a key={x.country} href={x.libraryUrl} target="_blank" rel="noreferrer noopener" className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]", x.coverage === "api" ? "border-success/40 text-success" : "text-muted-foreground hover:text-foreground")} title={x.coverage === "api" ? "Ads come in through the Ad Library API" : "Outside the EU: open the public Ad Library"}>
                        {x.country} {x.coverage === "api" ? "· API" : "· Ad Library"} <ExternalLink className="size-3" aria-hidden />
                      </a>
                    ))}
                  </div>
                  {c.lastError && <p className="flex items-start gap-1 text-xs text-destructive"><AlertTriangle className="mt-0.5 size-3 shrink-0" aria-hidden /> {c.lastError}</p>}
                </div>
                {canEdit && <CompetitorMenu c={c} onEdit={() => setForm(c)} onChanged={invalidate} />}
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      {d.tagSummary.length > 0 && (
        <SectionCard title="What competitors lean on" description="Most common tags across their ads (read from the ad text; the Ad Library API gives no pictures).">
          <ul className="flex flex-wrap gap-1.5">
            {d.tagSummary.map((t) => (
              <li key={t.key}>
                <Badge variant="secondary" className="h-6 px-2 text-xs">{t.label} · {t.ads}</Badge>
              </li>
            ))}
          </ul>
        </SectionCard>
      )}

      {d.competitors.length > 0 && <AdsFeed competitors={d.competitors} filter={filter} setFilter={setFilter} />}

      <CompetitorForm value={form} onClose={() => setForm(null)} onSaved={invalidate} />
    </div>
  );
}

function Coverage({ setup }: { setup: CompetitorsDTO["setup"] }) {
  const { workspace } = useWorkspace();
  return (
    <div className="space-y-2 rounded-xl border px-4 py-3 text-sm">
      <p className="flex items-start gap-2">
        <Info className="mt-0.5 size-4 shrink-0 text-info" aria-hidden />
        <span>
          Meta&apos;s Ad Library API returns a brand&apos;s regular ads <strong>only when they reached the EU</strong>. For India, the UK, the US and other countries we link to the public Ad Library instead (we never scrape). Stored per ad: text, start date, platforms, running or stopped — the API has no images or videos, so open the ad in the Ad Library to see the creative.
        </span>
      </p>
      {setup.sample && <p className="text-muted-foreground">This workspace uses the sample Meta login: the ads below are sample data for testing.</p>}
      {(!setup.metaConnected || setup.accessProblem) && (
        <div className="rounded-lg bg-warning-soft/50 p-3">
          <p className="font-medium">{setup.metaConnected ? setup.accessProblem : "Connect a Meta login to read EU ads."}</p>
          <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-muted-foreground">
            {setup.steps.map((s) => <li key={s}>{s}</li>)}
          </ol>
          <div className="mt-2 flex gap-3">
            {!setup.metaConnected && <Link href={`/w/${workspace.id}/integrations`} className="font-medium text-primary hover:underline">Open Integrations</Link>}
            <a href={setup.docsUrl} target="_blank" rel="noreferrer noopener" className="font-medium text-primary hover:underline">Ad Library API page</a>
          </div>
        </div>
      )}
    </div>
  );
}

function CompetitorMenu({ c, onEdit, onChanged }: { c: CompetitorDTO; onEdit: () => void; onChanged: () => void }) {
  const { workspace } = useWorkspace();
  const remove = useMutation({
    mutationFn: () => api(`/workspaces/${workspace.id}/competitors/${c.id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success(`${c.name} removed with its stored ads.`);
      onChanged();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${c.name}`}><MoreHorizontal /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={onEdit}><Pencil /> Edit</DropdownMenuItem>
        <DropdownMenuItem variant="destructive" onSelect={() => remove.mutate()}><Trash2 /> Remove</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function CompetitorForm({ value, onClose, onSaved }: { value: CompetitorDTO | "new" | null; onClose: () => void; onSaved: () => void }) {
  const { workspace } = useWorkspace();
  const editing = value && value !== "new" ? value : null;
  const [state, setState] = useState({ name: "", website: "", pageIds: "", searchTerms: "", countries: "", active: true });
  const [openFor, setOpenFor] = useState<string | null>(null);
  const key = value === "new" ? "new" : (value?.id ?? null);
  if (key && openFor !== key) {
    setOpenFor(key);
    setState(
      editing
        ? { name: editing.name, website: editing.website ?? "", pageIds: editing.pageIds.join(", "), searchTerms: editing.searchTerms ?? "", countries: editing.countries.map((c) => c.country).join(", "), active: editing.active }
        : { name: "", website: "", pageIds: "", searchTerms: "", countries: "IN", active: true },
    );
  }
  if (!key && openFor) setOpenFor(null);
  const split = (s: string) => s.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);
  const countries = split(state.countries).map((c) => c.toUpperCase());
  const save = useMutation({
    mutationFn: () => {
      const body = { name: state.name, website: state.website || null, pageIds: split(state.pageIds), searchTerms: state.searchTerms || null, countries, active: state.active };
      return editing ? api(`/workspaces/${workspace.id}/competitors/${editing.id}`, { method: "PATCH", body }) : api(`/workspaces/${workspace.id}/competitors`, { method: "POST", body });
    },
    onSuccess: () => {
      toast.success(editing ? "Competitor saved" : "Competitor added. Use Check now to read its ads.");
      onSaved();
      onClose();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  return (
    <Dialog open={Boolean(value)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? `Edit ${editing.name}` : "Add competitor"}</DialogTitle>
          <DialogDescription>A Page ID finds exactly their ads; without one we search the name as keywords and keep ads from Pages with that name.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="c-name">Name</Label>
            <Input id="c-name" value={state.name} onChange={(e) => setState({ ...state, name: e.target.value })} required maxLength={120} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="c-page">Facebook Page IDs or links</Label>
            <Input id="c-page" value={state.pageIds} onChange={(e) => setState({ ...state, pageIds: e.target.value })} placeholder="e.g. 102345678901234 or an Ad Library link" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="c-terms">Keywords (when there&apos;s no Page ID)</Label>
            <Input id="c-terms" value={state.searchTerms} onChange={(e) => setState({ ...state, searchTerms: e.target.value })} placeholder="Defaults to the name" maxLength={100} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="c-countries">Countries (2-letter codes)</Label>
            <Input id="c-countries" value={state.countries} onChange={(e) => setState({ ...state, countries: e.target.value })} placeholder="IN, DE, FR" />
            <p className="text-xs text-muted-foreground">
              {countries.length ? countries.map((c) => `${c}: ${isEuCountry(c) ? "API" : "Ad Library link"}`).join(" · ") : "EU countries come in through the API; others get a link."}
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="c-site">Website (optional)</Label>
            <Input id="c-site" value={state.website} onChange={(e) => setState({ ...state, website: e.target.value })} />
          </div>
          {editing && (
            <div className="flex items-center gap-2">
              <Switch id="c-active" checked={state.active} onCheckedChange={(v) => setState({ ...state, active: v })} />
              <Label htmlFor="c-active" className="font-normal">Keep checking this competitor</Label>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={save.isPending}>{save.isPending && <Loader2 className="animate-spin" />} Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AdsFeed({ competitors, filter, setFilter }: { competitors: CompetitorDTO[]; filter: { competitorId: string; onlyNew: boolean }; setFilter: (f: { competitorId: string; onlyNew: boolean }) => void }) {
  const { workspace, can } = useWorkspace();
  const q = useQuery({
    queryKey: adsKey(workspace.id, filter.competitorId, filter.onlyNew),
    queryFn: () => api<CompetitorAdDTO[]>(`/workspaces/${workspace.id}/competitors/ads`, { query: { competitorId: filter.competitorId || undefined, new: filter.onlyNew ? "true" : undefined } }),
  });
  const [editing, setEditing] = useState<CompetitorAdDTO | null>(null);
  const name = competitors.find((c) => c.id === filter.competitorId)?.name;
  return (
    <SectionCard
      title={name ? `${name}'s ads` : "Competitor ads"}
      description="Newest first. Open an ad in the Ad Library to see its picture or video."
      action={
        <div className="flex items-center gap-3">
          {filter.competitorId && <Button variant="ghost" size="sm" onClick={() => setFilter({ ...filter, competitorId: "" })}>All competitors</Button>}
          <div className="flex items-center gap-2">
            <Switch id="only-new" checked={filter.onlyNew} onCheckedChange={(v) => setFilter({ ...filter, onlyNew: v })} />
            <Label htmlFor="only-new" className="text-sm font-normal">New this week</Label>
          </div>
        </div>
      }
      flush
    >
      {!q.data ? (
        <Skeleton className="m-5 h-40" />
      ) : q.data.length === 0 ? (
        <p className="px-5 py-6 text-sm text-muted-foreground">No ads stored yet. Ads come in for EU countries after a check; for other countries use the Ad Library links above.</p>
      ) : (
        <ul className="divide-y">
          {q.data.map((a) => (
            <li key={a.id} className="space-y-1.5 px-5 py-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span className="font-semibold text-foreground">{a.competitorName}</span>
                {a.isNew && <Badge variant="success" className="h-5 px-1.5 text-[10px]">New</Badge>}
                <span>{a.active ? "Running" : "Stopped"}{a.startedAt ? ` · since ${shortDate(a.startedAt.slice(0, 10))}` : ""}</span>
                {a.platforms.length > 0 && <span>· {a.platforms.map((p) => p.toLowerCase()).join(", ")}</span>}
                {a.euReach != null && <span>· EU reach {a.euReach.toLocaleString("en-IN")}</span>}
                <a href={a.libraryUrl} target="_blank" rel="noreferrer noopener" className="ml-auto inline-flex items-center gap-1 text-primary hover:underline">
                  Ad Library <ExternalLink className="size-3" aria-hidden />
                </a>
              </div>
              {a.titles[0] && <p className="text-sm font-semibold">{a.titles[0]}</p>}
              {a.bodies[0] && <p className="line-clamp-3 text-sm whitespace-pre-line">{a.bodies[0]}</p>}
              <div className="flex flex-wrap items-center gap-2">
                <TagChips tags={a.tags} />
                {a.tagStatus !== "DONE" && <span className="text-[11px] text-muted-foreground">{a.tagStatus === "PENDING" ? "Waiting for AI tags" : "Not tagged yet"}</span>}
                {can("campaigns:edit") && (
                  <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => setEditing(a)}>
                    <Pencil className="size-3" /> Tags
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <EditTagsDialog
        title={editing ? `${editing.competitorName}: ${editing.titles[0] ?? editing.bodies[0] ?? ""}` : ""}
        tags={editing?.tags ?? null}
        path={editing ? `/workspaces/${workspace.id}/competitors/ads/${editing.id}/tags` : null}
        invalidate={[["competitor-ads", workspace.id], ["competitors", workspace.id]]}
        textOnly
        onClose={() => setEditing(null)}
      />
    </SectionCard>
  );
}
