"use client";

import type { ReplayFacts, ReplaySummaryDTO } from "@ashniva/shared";
import { useQueryClient } from "@tanstack/react-query";
import { DoorOpen, RefreshCw, Sparkles } from "lucide-react";
import { useState } from "react";
import { useWorkspace } from "@/components/app/workspace-context";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { toastError } from "@/lib/forms";
import { qk2 } from "@/lib/queries";
import { cn } from "@/lib/utils";

type Lang = "en" | "hi";

/**
 * Under a recording: "what did this visitor do and where did they get stuck", and "why do people leave
 * this page" across recent recordings. Both are cached on the server; regenerating is for managers.
 */
export function ReplaySummaryPanel({ workspaceId, propertyId, sessionId, path }: { workspaceId: string; propertyId: string; sessionId: string; path: string | null }) {
  const { can } = useWorkspace();
  const queryClient = useQueryClient();
  const [lang, setLang] = useState<Lang>("en");
  const [visit, setVisit] = useState<ReplaySummaryDTO | null>(null);
  const [page, setPage] = useState<ReplaySummaryDTO | null>(null);
  const [busy, setBusy] = useState<"visit" | "page" | null>(null);
  const base = `/workspaces/${workspaceId}/site/properties/${propertyId}`;
  const leavePath = (visit?.facts as ReplayFacts | undefined)?.lastPath ?? path ?? "/";

  async function load(kind: "visit" | "page", opts: { refresh?: boolean; language?: Lang } = {}) {
    setBusy(kind);
    const language = opts.language ?? lang;
    try {
      if (kind === "visit") setVisit(await api<ReplaySummaryDTO>(`${base}/replays/${sessionId}/summary`, { query: { language, refresh: opts.refresh || undefined } }));
      else setPage(await api<ReplaySummaryDTO>(`${base}/page-summary`, { query: { path: leavePath, language, refresh: opts.refresh || undefined } }));
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
      void queryClient.invalidateQueries({ queryKey: qk2.aiStatus(workspaceId) });
    }
  }

  function switchLang(l: Lang) {
    setLang(l);
    if (visit) void load("visit", { language: l });
    if (page) void load("page", { language: l });
  }

  return (
    <section className="rounded-2xl border bg-card" aria-label="Recording summary">
      <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Sparkles className="size-4 text-lilac-ink" aria-hidden /> What happened
        </h3>
        <div role="group" aria-label="Language" className="ml-auto inline-flex gap-0.5 rounded-lg bg-muted p-0.5">
          {([["en", "English"], ["hi", "Hinglish"]] as const).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={lang === id} onClick={() => switchLang(id)} className={cn("h-7 rounded-md px-2.5 text-xs font-semibold", lang === id ? "bg-card text-foreground shadow-soft-1" : "text-muted-foreground hover:text-foreground")}>
              {label}
            </button>
          ))}
        </div>
      </header>

      <div className="grid divide-y md:grid-cols-2 md:divide-x md:divide-y-0">
        <Block
          title="This visit"
          empty="Summarize what this visitor did and where they got stuck."
          action="Summarize visit"
          icon={Sparkles}
          data={visit}
          busy={busy === "visit"}
          canRefresh={can("campaigns:edit")}
          onLoad={(refresh) => load("visit", { refresh })}
        />
        <Block
          title={`Why people leave ${leavePath}`}
          empty={`Read recent recordings that visited ${leavePath} and explain why people leave.`}
          action="Explain this page"
          icon={DoorOpen}
          data={page}
          busy={busy === "page"}
          canRefresh={can("campaigns:edit")}
          onLoad={(refresh) => load("page", { refresh })}
        />
      </div>
    </section>
  );
}

function Block({ title, empty, action, icon: Icon, data, busy, canRefresh, onLoad }: { title: string; empty: string; action: string; icon: typeof Sparkles; data: ReplaySummaryDTO | null; busy: boolean; canRefresh: boolean; onLoad: (refresh: boolean) => void }) {
  return (
    <div className="flex min-w-0 flex-col gap-2 p-4">
      <div className="flex items-center gap-2">
        <h4 className="truncate text-xs font-semibold tracking-wide text-muted-foreground uppercase">{title}</h4>
        {data && canRefresh && (
          <Button size="icon-sm" variant="ghost" className="ml-auto text-muted-foreground" onClick={() => onLoad(true)} disabled={busy} aria-label="Write again">
            <RefreshCw className={cn(busy && "animate-spin")} />
          </Button>
        )}
      </div>
      {!data ? (
        <>
          <p className="text-sm text-muted-foreground">{empty}</p>
          <Button size="sm" variant="outline" className="self-start" onClick={() => onLoad(false)} loading={busy}>
            {!busy && <Icon />} {action}
          </Button>
        </>
      ) : (
        <>
          <p className="text-sm leading-relaxed">{data.summary}</p>
          {data.points.length > 0 && (
            <ul className="space-y-1.5">
              {data.points.map((p, i) => (
                <li key={i} className="flex gap-2 text-[0.8125rem]">
                  <span className="mt-[0.45rem] size-1.5 shrink-0 rounded-full bg-warning" aria-hidden />
                  <span>{p}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-[11px] text-muted-foreground">
            {data.source === "AI" ? "Written by AI" : "Plain summary (AI off)"} · {timeAgo(data.generatedAt)} · typed text is never read
          </p>
        </>
      )}
    </div>
  );
}
