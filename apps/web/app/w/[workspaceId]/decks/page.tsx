"use client";

import { CLIENT_UPDATE_LANGUAGES, DECK_KINDS, type ClientUpdateLanguage, type DeckKind, type MeetingDeckDTO } from "@ashniva/shared";
import { Download, Eye, Loader2, Plus, Presentation, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, ErrorState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { FormField } from "@/components/form-field";
import { NoAccess } from "@/components/settings/no-access";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { clientHealthApi, clientHealthKeys, deckDownloadUrl, useInvalidate, useMeetingDecks } from "@/lib/client-health-queries";
import { dateTime, longDate } from "@/lib/format";
import { toastError } from "@/lib/forms";

/** Meeting decks: monthly or quarterly review slides, made by the worker as PowerPoint and PDF, optionally shared in the portal. */
export default function MeetingDecksPage() {
  const { workspace, can } = useWorkspace();
  const allowed = can("client_health:view");
  const decks = useMeetingDecks(workspace.id, allowed);
  const [creating, setCreating] = useState(false);

  const header = (
    <PageHeader
      title="Meeting decks"
      description="A review deck for your client meeting: results against goals, channels, campaigns, top creatives, what we changed and what's next."
      actions={
        allowed && (
          <Button onClick={() => setCreating(true)}>
            <Plus /> New deck
          </Button>
        )
      }
    />
  );
  if (!allowed) {
    return (
      <div className="space-y-6">
        {header}
        <NoAccess what="meeting decks" />
      </div>
    );
  }
  return (
    <div className="space-y-6">
      {header}
      {decks.isError ? (
        <ErrorState message={decks.error.message} onRetry={() => decks.refetch()} />
      ) : !decks.data ? (
        <div role="status" aria-busy="true" aria-label="Loading" className="space-y-3">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-20 rounded-xl" />
          ))}
        </div>
      ) : decks.data.length === 0 ? (
        <SectionCard>
          <EmptyState icon={Presentation} title="No decks yet" description="Make one for last month or last quarter. It takes under a minute." action={<Button onClick={() => setCreating(true)}>New deck</Button>} />
        </SectionCard>
      ) : (
        <SectionCard flush title="Decks" description="Download as PowerPoint to edit, or as PDF to send. Shared decks show in the client portal under Reviews.">
          <ul className="divide-y border-t">
            {decks.data.map((d) => (
              <DeckRow key={d.id} workspaceId={workspace.id} deck={d} />
            ))}
          </ul>
        </SectionCard>
      )}
      {creating && <NewDeckDialog workspaceId={workspace.id} onClose={() => setCreating(false)} />}
    </div>
  );
}

/** The deck's PDF inside the app. It is fetched with the person's own sign-in and shown from memory, so the download route stays download-only. */
function DeckPreview({ workspaceId, deck, onClose }: { workspaceId: string; deck: MeetingDeckDTO; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let made: string | null = null;
    let cancelled = false;
    fetch(deckDownloadUrl(workspaceId, deck.id, "pdf"), { credentials: "include" })
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((buf) => {
        if (cancelled) return;
        made = URL.createObjectURL(new Blob([buf], { type: "application/pdf" }));
        setUrl(made);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [workspaceId, deck.id]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92svh] sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>{deck.title}</DialogTitle>
          <DialogDescription>Preview of the PDF. Download it from the deck list to share it.</DialogDescription>
        </DialogHeader>
        {failed ? (
          <p className="rounded-lg bg-destructive-soft p-3 text-sm text-destructive">Couldn&apos;t load the preview. Try the PDF download instead.</p>
        ) : !url ? (
          <Skeleton className="h-[70svh] w-full rounded-lg" />
        ) : (
          <iframe src={url} title={`Preview of ${deck.title}`} className="h-[70svh] w-full rounded-lg border bg-sunken" />
        )}
      </DialogContent>
    </Dialog>
  );
}

function DeckRow({ workspaceId, deck: d }: { workspaceId: string; deck: MeetingDeckDTO }) {
  const [preview, setPreview] = useState(false);
  const invalidate = useInvalidate();
  const [busy, setBusy] = useState<"share" | "delete" | null>(null);
  const working = d.status === "queued" || d.status === "generating";

  async function share(on: boolean) {
    setBusy("share");
    try {
      await clientHealthApi.shareDeck(workspaceId, d.id, on);
      await invalidate(clientHealthKeys.decks(workspaceId));
      toast.success(on ? "Shared in the client portal" : "Removed from the client portal");
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
    }
  }
  async function remove() {
    setBusy("delete");
    try {
      await clientHealthApi.deleteDeck(workspaceId, d.id);
      await invalidate(clientHealthKeys.decks(workspaceId));
      toast.success("Deck deleted");
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
    }
  }

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4">
      {preview && <DeckPreview workspaceId={workspaceId} deck={d} onClose={() => setPreview(false)} />}
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 font-semibold">
          {d.title}
          {working ? (
            <Badge variant="info">
              <Loader2 className="animate-spin" /> {d.status === "queued" ? "Queued" : "Making it"}
            </Badge>
          ) : d.status === "failed" ? (
            <Badge variant="destructive">Failed</Badge>
          ) : null}
        </p>
        <p className="text-sm text-muted-foreground">
          {longDate(d.periodStart)} – {longDate(d.periodEnd)} · {CLIENT_UPDATE_LANGUAGES.find((l) => l.key === d.language)?.label ?? d.language}
          {d.readyAt ? ` · made ${dateTime(d.readyAt)}` : ""}
          {d.createdBy ? ` by ${d.createdBy}` : ""}
        </p>
        {d.status === "failed" && d.error && <p className="text-sm text-destructive">{d.error}</p>}
      </div>
      {d.status === "ready" && (
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-sm font-semibold">
            <Switch checked={d.sharedInPortal} onCheckedChange={share} disabled={!!busy} aria-label={`Share ${d.title} in the client portal`} />
            In portal
          </label>
          {d.hasPptx && (
            <Button size="sm" variant="outline" asChild>
              <a href={deckDownloadUrl(workspaceId, d.id, "pptx")} download>
                <Download /> PowerPoint
              </a>
            </Button>
          )}
          {d.hasPdf && (
            <Button size="sm" variant="outline" onClick={() => setPreview(true)}>
              <Eye /> Preview
            </Button>
          )}
          {d.hasPdf && (
            <Button size="sm" variant="outline" asChild>
              <a href={deckDownloadUrl(workspaceId, d.id, "pdf")} download>
                <Download /> PDF
              </a>
            </Button>
          )}
        </div>
      )}
      {!working && (
        <Button size="icon-sm" variant="ghost" onClick={remove} disabled={!!busy} aria-label={`Delete ${d.title}`}>
          <Trash2 />
        </Button>
      )}
    </li>
  );
}

function NewDeckDialog({ workspaceId, onClose }: { workspaceId: string; onClose: () => void }) {
  const invalidate = useInvalidate();
  const [kind, setKind] = useState<DeckKind>("monthly");
  const [language, setLanguage] = useState<ClientUpdateLanguage>("en");
  const [periodOf, setPeriodOf] = useState("");
  const [busy, setBusy] = useState(false);

  async function create() {
    setBusy(true);
    try {
      await clientHealthApi.createDeck(workspaceId, { kind, language, ...(periodOf ? { periodOf } : {}) });
      await invalidate(clientHealthKeys.decks(workspaceId));
      toast.success("Making your deck. It shows here when it's ready.");
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New meeting deck</DialogTitle>
          <DialogDescription>Built from this workspace&apos;s data. The “what&apos;s next” slide uses the same AI summary as client updates.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <FormField id="deck-kind" label="Review">
            <Select value={kind} onValueChange={(v) => setKind(v as DeckKind)}>
              <SelectTrigger id="deck-kind" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DECK_KINDS.map((k) => (
                  <SelectItem key={k.key} value={k.key}>
                    {k.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <FormField id="deck-period" label={kind === "monthly" ? "Any day in the month" : "Any day in the quarter"} hint={`Empty: the last full ${kind === "monthly" ? "month" : "quarter"}.`}>
            <Input id="deck-period" type="date" value={periodOf} onChange={(e) => setPeriodOf(e.target.value)} />
          </FormField>
          <FormField id="deck-lang" label="Language">
            <Select value={language} onValueChange={(v) => setLanguage(v as ClientUpdateLanguage)}>
              <SelectTrigger id="deck-lang" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CLIENT_UPDATE_LANGUAGES.map((l) => (
                  <SelectItem key={l.key} value={l.key}>
                    {l.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={create} loading={busy}>
            Make deck
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
