"use client";

import { CREATIVE_TAXONOMY, tagValueLabel, type CreativeTagDimension, type CreativeTags, type TaggedAdDTO } from "@ashniva/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ImageOff, Loader2, Pencil, Tags } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState, ErrorState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { PlatformIcon } from "@/components/platform-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { SectionCard } from "@/components/ui/section-card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorMessage } from "@/lib/api";
import { useDateRange } from "@/lib/date-range";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";

const STATUS: Record<TaggedAdDTO["status"], string> = { DONE: "", PENDING: "Waiting for AI", FAILED: "Couldn't read", SKIPPED: "Nothing to read", UNTAGGED: "Not tagged" };
const SOURCE: Record<string, string> = { AI: "AI", CACHE: "AI (same creative)", MANUAL: "Edited" };

/** Tag chips for a creative ("unknown" left out). */
export function TagChips({ tags, max = 12 }: { tags: CreativeTags; max?: number }) {
  const chips = CREATIVE_TAXONOMY.flatMap((d) => (tags[d.key] ?? []).filter((v) => v !== "unknown").map((v) => ({ key: `${d.key}:${v}`, dim: d.label, label: tagValueLabel(d.key, v) })));
  if (!chips.length) return null;
  return (
    <ul className="flex flex-wrap gap-1" aria-label="Tags">
      {chips.slice(0, max).map((c) => (
        <li key={c.key}>
          <Badge variant="secondary" className="h-5 px-1.5 text-[10px] font-medium" title={c.dim}>
            {c.label}
          </Badge>
        </li>
      ))}
    </ul>
  );
}

export function TaggedAds() {
  const { workspace, can } = useWorkspace();
  const { from, to, ready } = useDateRange();
  const q = useQuery({
    queryKey: ["creative-tagged-ads", workspace.id, from, to],
    queryFn: () => api<TaggedAdDTO[]>(`/workspaces/${workspace.id}/creative-insights/ads`, { query: { from, to } }),
    enabled: ready,
    placeholderData: keepPreviousData,
  });
  const [editing, setEditing] = useState<TaggedAdDTO | null>(null);
  if (q.isError) return <ErrorState message="Couldn't load ads." onRetry={() => q.refetch()} />;
  if (!q.data) return <Skeleton className="h-72 w-full" />;
  if (!q.data.length) return <EmptyState icon={Tags} title="No ads with spend in this range" description="Ads appear here once ad-level data is synced." />;

  return (
    <SectionCard title="Ads & tags" description="Ads with spend in the range, most spend first. Fix a tag the AI got wrong: your edit stays until the ad's picture or copy changes." flush>
      <ul className="divide-y">
        {q.data.map((a) => (
          <li key={a.adId} className="grid gap-3 px-5 py-3 sm:grid-cols-[4rem_minmax(0,1fr)_auto] sm:items-center">
            <div className="size-16 overflow-hidden rounded-lg border bg-muted">
              {a.thumbnailUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={a.thumbnailUrl} alt="" className="size-full object-cover" loading="lazy" referrerPolicy="no-referrer" />
              ) : (
                <div className="flex size-full items-center justify-center text-muted-foreground"><ImageOff className="size-4" aria-hidden /></div>
              )}
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2">
                <PlatformIcon platform={a.platform} size="xs" />
                <span className="truncate text-sm font-semibold">{a.adName}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{money(a.spend, workspace.currency)}</span>
              </div>
              {a.headline && <p className="truncate text-xs text-muted-foreground">{a.headline}</p>}
              {a.status === "DONE" ? (
                <div className="flex flex-wrap items-center gap-2">
                  <TagChips tags={a.tags} />
                  {a.source && <span className="text-[10px] text-muted-foreground">{SOURCE[a.source]}{a.outdated ? " · older taxonomy" : ""}</span>}
                </div>
              ) : (
                <p className={cn("text-xs", a.status === "FAILED" ? "text-destructive" : "text-muted-foreground")}>
                  {STATUS[a.status]}
                  {a.error ? `: ${a.error}` : ""}
                </p>
              )}
            </div>
            {can("campaigns:edit") && (
              <Button variant="outline" size="sm" onClick={() => setEditing(a)}>
                <Pencil /> Edit tags
              </Button>
            )}
          </li>
        ))}
      </ul>
      <EditTagsDialog
        title={editing?.adName ?? ""}
        tags={editing?.tags ?? null}
        path={editing ? `/workspaces/${workspace.id}/creative-insights/ads/${editing.adId}/tags` : null}
        invalidate={[["creative-tagged-ads", workspace.id], ["creative-insights", workspace.id]]}
        onClose={() => setEditing(null)}
      />
    </SectionCard>
  );
}

/** Edit form for one creative's tags; `textOnly` hides the visual dimensions (competitor ads). */
export function EditTagsDialog({ title, tags, path, invalidate, textOnly, onClose }: { title: string; tags: CreativeTags | null; path: string | null; invalidate: readonly (readonly string[])[]; textOnly?: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<CreativeTags>({});
  const [openFor, setOpenFor] = useState<string | null>(null);
  if (path && openFor !== path) {
    setOpenFor(path);
    setDraft(tags ?? {});
  }
  const save = useMutation({
    mutationFn: () => api(path!, { method: "PATCH", body: { tags: draft } }),
    onSuccess: () => {
      toast.success("Tags saved");
      for (const k of invalidate) void qc.invalidateQueries({ queryKey: k });
      onClose();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const dims = CREATIVE_TAXONOMY.filter((d) => !textOnly || !d.visual);
  const set = (k: CreativeTagDimension, v: string[]) => setDraft((d) => ({ ...d, [k]: v }));
  return (
    <Dialog open={Boolean(path)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Edit tags</DialogTitle>
          <DialogDescription className="truncate">{title}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {dims.map((d) =>
            d.multi ? (
              <fieldset key={d.key} className="space-y-1.5 sm:col-span-2">
                <legend className="text-sm font-medium">{d.label} <span className="font-normal text-muted-foreground">(up to 3)</span></legend>
                <div className="flex flex-wrap gap-1.5">
                  {d.values.map((v) => {
                    const on = (draft[d.key] ?? []).includes(v.value);
                    return (
                      <button
                        key={v.value}
                        type="button"
                        aria-pressed={on}
                        onClick={() => set(d.key, on ? (draft[d.key] ?? []).filter((x) => x !== v.value) : [...(draft[d.key] ?? []), v.value].slice(-3))}
                        className={cn("rounded-full border px-2.5 py-1 text-xs transition-colors", on ? "border-primary bg-primary-soft text-primary-ink" : "hover:bg-muted")}
                      >
                        {v.label}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            ) : (
              <div key={d.key} className="space-y-1.5">
                <Label htmlFor={`tag-${d.key}`}>{d.label}</Label>
                <Select value={draft[d.key]?.[0] ?? ""} onValueChange={(v) => set(d.key, v ? [v] : [])}>
                  <SelectTrigger id={`tag-${d.key}`} className="w-full"><SelectValue placeholder="Not set" /></SelectTrigger>
                  <SelectContent>
                    {d.values.map((v) => <SelectItem key={v.value} value={v.value}>{v.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            ),
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending && <Loader2 className="animate-spin" />} Save tags
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
