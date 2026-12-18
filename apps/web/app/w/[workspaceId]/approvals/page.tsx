"use client";

import {
  APPROVAL_KINDS,
  type ApprovalDetailDTO,
  type ApprovalKind,
  type ApprovalSourcesDTO,
  type ApprovalSummaryDTO,
  type ApprovalCopy,
} from "@ashniva/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardCheck, ExternalLink, FileImage, Plus, Send, Trash2, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { toast } from "sonner";
import { ApprovalSnapshotView, ApprovalStatusBadge, ApprovalThread, ChangesList, kindLabel } from "@/components/approvals/approval-view";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, ErrorState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { FormField } from "@/components/form-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { longDate, timeAgo } from "@/lib/format";
import { toastError } from "@/lib/forms";
import { cn } from "@/lib/utils";

const TABS = [
  { key: "open", label: "Open" },
  { key: "APPROVED", label: "Approved" },
  { key: "all", label: "All" },
] as const;

export default function ApprovalsPage() {
  return (
    <Suspense>
      <Approvals />
    </Suspense>
  );
}

function Approvals() {
  const { workspace, can } = useWorkspace();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("open");
  const [sending, setSending] = useState(false);
  const openId = params.get("approval");
  const list = useQuery({
    queryKey: ["approvals", workspace.id, tab],
    queryFn: () => api<{ approvals: ApprovalSummaryDTO[]; portalReady: boolean }>(`/workspaces/${workspace.id}/approvals`, { query: { status: tab } }),
  });
  const setOpen = (id: string | null) => router.replace(id ? `${pathname}?approval=${id}` : pathname, { scroll: false });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Client approvals"
        description="Send creatives, ad copy, campaign drafts, landing pages and budget changes to your client. They approve or ask for changes in their portal."
        actions={
          can("approvals:send") && (
            <Button onClick={() => setSending(true)}>
              <Send /> Send for approval
            </Button>
          )
        }
      />
      {list.data && !list.data.portalReady && (
        <div className="surface-card flex flex-col gap-3 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
          <span>Clients approve in your white-label client portal. Turn it on and add this workspace to it first.</span>
          {can("org:update") && (
            <Button asChild variant="outline" size="sm">
              <Link href={`/w/${workspace.id}/settings/portal`}>Client portal settings</Link>
            </Button>
          )}
        </div>
      )}
      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <TabsList>
          {TABS.map((t) => (
            <TabsTrigger key={t.key} value={t.key}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <SectionCard flush rise>
        {list.isError ? (
          <ErrorState message="Couldn't load approvals." onRetry={() => void list.refetch()} />
        ) : !list.data ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-14 rounded-lg" />
            ))}
          </div>
        ) : list.data.approvals.length === 0 ? (
          <EmptyState icon={ClipboardCheck} title={tab === "open" ? "Nothing waiting on the client" : "No approvals yet"} description="Send something for approval and it shows up here with the client's answer." />
        ) : (
          <ul className="divide-y">
            {list.data.approvals.map((a) => (
              <li key={a.id}>
                <button type="button" onClick={() => setOpen(a.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-sunken/60 sm:px-5">
                  <Thumb url={a.thumbUrl} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{a.title}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {kindLabel(a.kind)} · v{a.version} · sent by {a.sentBy ?? "—"} · {timeAgo(a.updatedAt)}
                      {a.comments > 0 && ` · ${a.comments} ${a.comments === 1 ? "comment" : "comments"}`}
                    </div>
                  </div>
                  {a.overdue && <Badge variant="destructive">Overdue</Badge>}
                  {a.overriddenAt && <Badge variant="warning">Published without approval</Badge>}
                  <ApprovalStatusBadge status={a.status} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
      {sending && <SendDialog onClose={() => setSending(false)} onSent={(id) => setOpen(id)} />}
      <Sheet open={!!openId} onOpenChange={(o) => !o && setOpen(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">{openId && <ApprovalDetail id={openId} />}</SheetContent>
      </Sheet>
    </div>
  );
}

function Thumb({ url }: { url: string | null }) {
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" className="size-11 shrink-0 rounded-lg border object-cover" />
  ) : (
    <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
      <FileImage className="size-5" />
    </span>
  );
}

function ApprovalDetail({ id }: { id: string }) {
  const { workspace, can } = useWorkspace();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["approval", workspace.id, id], queryFn: () => api<ApprovalDetailDTO>(`/workspaces/${workspace.id}/approvals/${id}`) });
  const [shown, setShown] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [comment, setComment] = useState("");
  const [newVersion, setNewVersion] = useState(false);
  const a = q.data;
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["approval", workspace.id, id] });
    void qc.invalidateQueries({ queryKey: ["approvals", workspace.id] });
  };
  async function post(body: { body: string; parentId?: string }) {
    setBusy(true);
    try {
      await api(`/workspaces/${workspace.id}/approvals/${id}/comments`, { method: "POST", body });
      refresh();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }
  async function withdraw() {
    setBusy(true);
    try {
      await api(`/workspaces/${workspace.id}/approvals/${id}/cancel`, { method: "POST" });
      toast.success("Withdrawn. The client no longer sees it.");
      refresh();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  if (q.isError) return <ErrorState message="Couldn't load this approval." onRetry={() => void q.refetch()} />;
  if (!a) return <Skeleton className="m-5 h-64 rounded-xl" />;
  const version = a.versions.find((v) => v.version === (shown ?? a.version)) ?? a.versions[a.versions.length - 1]!;
  const itemLink =
    a.draftId ? `/w/${workspace.id}/campaigns/new?draft=${a.draftId}` : a.landingPageId ? `/w/${workspace.id}/pages/${a.landingPageId}` : a.suggestionId ? `/w/${workspace.id}/automations` : null;
  return (
    <div className="space-y-5 p-5">
      <SheetHeader className="p-0">
        <SheetTitle className="pr-8">{a.title}</SheetTitle>
        <SheetDescription>
          {kindLabel(a.kind)} · sent by {a.sentBy ?? "—"}
          {a.dueAt && ` · answer by ${longDate(a.dueAt)}`}
        </SheetDescription>
      </SheetHeader>
      <div className="flex flex-wrap items-center gap-2">
        <ApprovalStatusBadge status={a.status} />
        {a.decidedBy && a.decidedAt && <span className="text-xs text-muted-foreground">by {a.decidedBy}, {timeAgo(a.decidedAt)}</span>}
        {a.overriddenAt && <Badge variant="warning">Published without approval {timeAgo(a.overriddenAt)}</Badge>}
        {itemLink && (
          <Button asChild size="sm" variant="ghost">
            <Link href={itemLink}>
              <ExternalLink /> Open the item
            </Link>
          </Button>
        )}
      </div>
      {a.versions.length > 1 && (
        <div role="group" aria-label="Version" className="flex flex-wrap gap-1">
          {a.versions.map((v) => (
            <button key={v.version} type="button" aria-pressed={v.version === version.version} onClick={() => setShown(v.version)} className={cn("h-8 rounded-md border px-3 text-xs font-semibold", v.version === version.version ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground")}>
              v{v.version}
            </button>
          ))}
        </div>
      )}
      <ChangesList changes={version.changes} />
      <ApprovalSnapshotView
        snapshot={{ ...version.snapshot, note: version.note }}
        comments={a.thread.filter((c) => c.version === version.version)}
        pageUrl={version.snapshot.page ? `/api/workspaces/${workspace.id}/approvals/${a.id}/versions/${version.version}/page` : null}
      />
      <section className="space-y-3">
        <h3 className="text-sm font-bold">Comments</h3>
        <ApprovalThread comments={a.thread} busy={busy} onReply={can("tasks:manage") ? (parentId, body) => post({ body, parentId }) : undefined} />
        {can("tasks:manage") && a.status !== "CANCELLED" && (
          <div className="space-y-2">
            <Textarea aria-label="Comment for the client" placeholder="Write to the client…" rows={2} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={4000} />
            <Button
              size="sm"
              disabled={busy || !comment.trim()}
              onClick={async () => {
                await post({ body: comment.trim() });
                setComment("");
              }}
            >
              Comment
            </Button>
          </div>
        )}
      </section>
      {can("approvals:send") && a.status !== "CANCELLED" && (
        <div className="flex flex-wrap gap-2 border-t pt-4">
          <Button onClick={() => setNewVersion(true)}>
            <Send /> Send new version
          </Button>
          <Button variant="ghost" onClick={withdraw} disabled={busy}>
            <X /> Withdraw
          </Button>
        </div>
      )}
      {newVersion && <NewVersionDialog approval={a} onClose={() => setNewVersion(false)} onSent={refresh} />}
    </div>
  );
}

function useSources(enabled: boolean) {
  const { workspace } = useWorkspace();
  return useQuery({ queryKey: ["approval-sources", workspace.id], queryFn: () => api<ApprovalSourcesDTO>(`/workspaces/${workspace.id}/approvals/sources`), enabled });
}

const emptyCopy = (): ApprovalCopy => ({ headline: "", primaryText: "", description: "", cta: "", url: "" });

function CreativePicker({ sources, value, onChange }: { sources: ApprovalSourcesDTO; value: string[]; onChange: (ids: string[]) => void }) {
  if (sources.creatives.length === 0) return <p className="text-sm text-muted-foreground">Upload images or videos on the Creatives page first.</p>;
  return (
    <div className="grid max-h-64 grid-cols-4 gap-2 overflow-y-auto sm:grid-cols-5">
      {sources.creatives.map((c) => {
        const on = value.includes(c.id);
        return (
          <button
            key={c.id}
            type="button"
            aria-pressed={on}
            title={c.name}
            onClick={() => onChange(on ? value.filter((x) => x !== c.id) : value.length < 10 ? [...value, c.id] : value)}
            className={cn("relative aspect-square overflow-hidden rounded-lg border-2 bg-muted", on ? "border-primary" : "border-transparent")}
          >
            {c.type === "IMAGE" ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={c.url} alt={c.name} className="size-full object-cover" />
            ) : (
              <span className="flex size-full items-center justify-center p-1 text-[10px] break-all text-muted-foreground">{c.name}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function CopyEditor({ value, onChange }: { value: ApprovalCopy[]; onChange: (v: ApprovalCopy[]) => void }) {
  const set = (i: number, patch: Partial<ApprovalCopy>) => onChange(value.map((c, n) => (n === i ? { ...c, ...patch } : c)));
  return (
    <div className="space-y-3">
      {value.map((c, i) => (
        <div key={i} className="surface-sunken space-y-2 rounded-xl p-3">
          <div className="flex items-center justify-between text-xs font-bold text-muted-foreground uppercase">
            Option {i + 1}
            {value.length > 1 && (
              <Button size="icon-xs" variant="ghost" aria-label={`Remove option ${i + 1}`} onClick={() => onChange(value.filter((_, n) => n !== i))}>
                <Trash2 />
              </Button>
            )}
          </div>
          <Input aria-label="Headline" placeholder="Headline" value={c.headline} maxLength={300} onChange={(e) => set(i, { headline: e.target.value })} />
          <Textarea aria-label="Primary text" placeholder="Primary text" rows={2} value={c.primaryText} maxLength={3000} onChange={(e) => set(i, { primaryText: e.target.value })} />
          <Input aria-label="Description" placeholder="Description (optional)" value={c.description} maxLength={1000} onChange={(e) => set(i, { description: e.target.value })} />
        </div>
      ))}
      {value.length < 10 && (
        <Button size="sm" variant="outline" onClick={() => onChange([...value, emptyCopy()])}>
          <Plus /> Add option
        </Button>
      )}
    </div>
  );
}

function SendDialog({ onClose, onSent }: { onClose: () => void; onSent: (id: string) => void }) {
  const { workspace, can } = useWorkspace();
  const qc = useQueryClient();
  const sources = useSources(true);
  const [kind, setKind] = useState<ApprovalKind>("CREATIVE");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [due, setDue] = useState("");
  const [creativeIds, setCreativeIds] = useState<string[]>([]);
  const [copy, setCopy] = useState<ApprovalCopy[]>([emptyCopy()]);
  const [itemId, setItemId] = useState("");
  const [busy, setBusy] = useState(false);
  const s = sources.data;

  async function send() {
    setBusy(true);
    try {
      const body = {
        kind,
        title: title.trim(),
        note: note.trim() || undefined,
        dueAt: due ? new Date(`${due}T18:00:00`).toISOString() : null,
        ...(kind === "CREATIVE" || kind === "AD_COPY" ? { creativeIds } : {}),
        ...(kind === "AD_COPY" ? { copy } : {}),
        ...(kind === "DRAFT" ? { draftId: itemId } : kind === "LANDING_PAGE" ? { landingPageId: itemId } : kind === "BUDGET" ? { suggestionId: itemId } : {}),
      };
      const res = await api<ApprovalDetailDTO>(`/workspaces/${workspace.id}/approvals`, { method: "POST", body });
      toast.success("Sent. Your client was emailed a link to their portal.");
      void qc.invalidateQueries({ queryKey: ["approvals", workspace.id] });
      onClose();
      onSent(res.id);
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  const items =
    kind === "DRAFT" ? s?.drafts.map((d) => ({ id: d.id, label: `${d.name} (${d.platform})` })) : kind === "LANDING_PAGE" ? s?.pages.map((p) => ({ id: p.id, label: `${p.title}${p.status === "draft" ? " (draft)" : ""}` })) : kind === "BUDGET" ? s?.budgets.map((b) => ({ id: b.id, label: `${b.campaignName}: ${b.summary}` })) : null;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Send for approval</DialogTitle>
          <DialogDescription>Your client sees it in their portal, gets an email, and approves or asks for changes.</DialogDescription>
        </DialogHeader>
        {s && !s.portalReady && (
          <p className="rounded-lg bg-warning-soft p-3 text-sm">
            The client portal isn&apos;t on for this workspace yet, so this can&apos;t be sent.{" "}
            {can("org:update") ? (
              <Link href={`/w/${workspace.id}/settings/portal`} className="font-semibold underline underline-offset-4">Turn it on in Client portal settings</Link>
            ) : (
              "Ask an owner or admin to turn it on in Settings → Client portal."
            )}
          </p>
        )}
        <div className="space-y-4">
          <div role="radiogroup" aria-label="What to send" className="flex flex-wrap gap-1.5">
            {APPROVAL_KINDS.filter((k) => k.key !== "MEDIA_PLAN" /* sent from Media plan */).map((k) => (
              <button
                key={k.key}
                type="button"
                role="radio"
                aria-checked={kind === k.key}
                title={k.description}
                onClick={() => {
                  setKind(k.key);
                  setItemId("");
                }}
                className={cn("h-8 rounded-md border px-3 text-[0.8125rem] font-semibold", kind === k.key ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:text-foreground")}
              >
                {k.label}
              </button>
            ))}
          </div>
          <FormField id="ap-title" label="Title">
            <Input id="ap-title" value={title} maxLength={200} placeholder="e.g. Diwali sale creatives" onChange={(e) => setTitle(e.target.value)} />
          </FormField>
          {!s ? (
            <Skeleton className="h-24 rounded-lg" />
          ) : kind === "CREATIVE" ? (
            <FormField id="ap-media" label={`Images and videos (${creativeIds.length}/10)`}>
              <CreativePicker sources={s} value={creativeIds} onChange={setCreativeIds} />
            </FormField>
          ) : kind === "AD_COPY" ? (
            <>
              <FormField id="ap-copy" label="Copy options" hint="Paste AI variants or write your own.">
                <CopyEditor value={copy} onChange={setCopy} />
              </FormField>
              <FormField id="ap-media" label="Images (optional)">
                <CreativePicker sources={s} value={creativeIds} onChange={setCreativeIds} />
              </FormField>
            </>
          ) : (
            <FormField id="ap-item" label={kind === "DRAFT" ? "Campaign draft" : kind === "LANDING_PAGE" ? "Landing page" : "Budget change waiting for approval"}>
              {items && items.length > 0 ? (
                <select id="ap-item" className="h-10 w-full rounded-lg border bg-card px-3 text-sm" value={itemId} onChange={(e) => setItemId(e.target.value)}>
                  <option value="">Choose…</option>
                  {items.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.label}
                    </option>
                  ))}
                </select>
              ) : (
                <p className="text-sm text-muted-foreground">Nothing to send here yet.</p>
              )}
            </FormField>
          )}
          <FormField id="ap-note" label="Note for the client (optional)">
            <Textarea id="ap-note" rows={2} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
          </FormField>
          <FormField id="ap-due" label="Answer needed by (optional)" hint="If they haven't answered by then, they get a daily reminder.">
            <Input id="ap-due" type="date" value={due} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setDue(e.target.value)} />
          </FormField>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={send} loading={busy} disabled={!title.trim() || (s ? !s.portalReady : true) || ((kind === "DRAFT" || kind === "LANDING_PAGE" || kind === "BUDGET") && !itemId) || (kind === "CREATIVE" && creativeIds.length === 0)}>
            <Send /> Send
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NewVersionDialog({ approval, onClose, onSent }: { approval: ApprovalDetailDTO; onClose: () => void; onSent: () => void }) {
  const { workspace } = useWorkspace();
  const editable = approval.kind === "CREATIVE" || approval.kind === "AD_COPY";
  const latest = approval.versions[approval.versions.length - 1]!.snapshot;
  const sources = useSources(editable);
  const [note, setNote] = useState("");
  const [creativeIds, setCreativeIds] = useState<string[]>(latest.media?.map((m) => m.id) ?? []);
  const [copy, setCopy] = useState<ApprovalCopy[]>(latest.copy?.length ? latest.copy : [emptyCopy()]);
  const [busy, setBusy] = useState(false);
  async function send() {
    setBusy(true);
    try {
      await api(`/workspaces/${workspace.id}/approvals/${approval.id}/versions`, {
        method: "POST",
        body: { note: note.trim() || undefined, ...(editable ? { creativeIds } : {}), ...(approval.kind === "AD_COPY" ? { copy } : {}) },
      });
      toast.success(`Version ${approval.version + 1} sent to the client.`);
      onSent();
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Send version {approval.version + 1}</DialogTitle>
          <DialogDescription>
            {editable ? "Change the items, then send. The client sees what changed." : `The ${kindLabel(approval.kind).toLowerCase()} is sent as it is now, with what changed since version ${approval.version}.`}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {editable && sources.data && (
            <>
              {approval.kind === "AD_COPY" && <CopyEditor value={copy} onChange={setCopy} />}
              <CreativePicker sources={sources.data} value={creativeIds} onChange={setCreativeIds} />
            </>
          )}
          <FormField id="nv-note" label="What did you change? (optional)">
            <Textarea id="nv-note" rows={2} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} placeholder="Made the logo bigger, as asked." />
          </FormField>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={send} loading={busy} disabled={approval.kind === "CREATIVE" && creativeIds.length === 0}>
            <Send /> Send version {approval.version + 1}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
