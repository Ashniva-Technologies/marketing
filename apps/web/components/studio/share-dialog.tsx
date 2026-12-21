"use client";

import { planHasFeature, type DashboardShareDTO, type PlanId } from "@ashniva/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Link2, Share2, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useWorkspace } from "@/components/app/workspace-context";
import { PasswordInput } from "@/components/password-input";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { useDashboardActions, useDashboards } from "@/lib/studio-queries";

const EXPIRY = [
  { v: "never", label: "Never expires", days: null },
  { v: "7", label: "In 7 days", days: 7 },
  { v: "30", label: "In 30 days", days: 30 },
  { v: "90", label: "In 90 days", days: 90 },
] as const;

const urlFor = (s: DashboardShareDTO) => `${window.location.origin}/${s.kind === "embed" ? "embed" : "d"}/${s.token}`;

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <Check /> : <Copy />} {done ? "Copied" : label}
    </Button>
  );
}

/** Public links and embeds for a published dashboard: who can open it, until when, and what they may change. */
export function ShareDialog({ ws, dashboardId, open, onOpenChange }: { ws: string; dashboardId: string; open?: boolean; onOpenChange?: (o: boolean) => void }) {
  const { org } = useWorkspace();
  const qc = useQueryClient();
  const list = useDashboards(ws);
  const actions = useDashboardActions(ws);
  const dash = list.data?.find((d) => d.id === dashboardId);
  const canEmbed = planHasFeature(org.plan as PlanId, "white_label");
  const key = ["dashboard-shares", ws, dashboardId];
  const shares = useQuery({ queryKey: key, queryFn: () => api<DashboardShareDTO[]>(`/workspaces/${ws}/dashboards/${dashboardId}/shares`) });
  const [kind, setKind] = useState<"link" | "embed">("link");
  const [password, setPassword] = useState("");
  const [expiry, setExpiry] = useState<(typeof EXPIRY)[number]["v"]>("never");
  const [within, setWithin] = useState(false);
  const [filters, setFilters] = useState(false);
  const [origins, setOrigins] = useState("");
  const [invite, setInvite] = useState("");

  const create = useMutation({
    mutationFn: () => {
      const days = EXPIRY.find((e) => e.v === expiry)!.days;
      return api<DashboardShareDTO>(`/workspaces/${ws}/dashboards/${dashboardId}/shares`, {
        method: "POST",
        body: {
          kind,
          ...(password ? { password } : {}),
          emails: kind === "link" ? invite.split(/[\s,;]+/).filter(Boolean) : [],
          expiresAt: days ? new Date(Date.now() + days * 86_400_000).toISOString() : null,
          rangePolicy: within ? "within" : "fixed",
          allowFilters: filters,
          embedOrigins: kind === "embed" ? origins.split(/[\s,]+/).filter(Boolean) : [],
        },
      });
    },
    onSuccess: () => {
      setPassword("");
      setInvite("");
      setOrigins("");
      void qc.invalidateQueries({ queryKey: key });
      toast.success("Link created");
    },
    onError: (e) => toast.error(e.message),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api(`/workspaces/${ws}/dashboards/${dashboardId}/shares/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: key });
      toast.success("Link turned off");
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open === undefined && (
        <DialogTrigger asChild>
          <Button variant="outline"><Share2 /> Share</Button>
        </DialogTrigger>
      )}
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Share this dashboard</DialogTitle>
          <DialogDescription>Anyone with a link sees the published version, without signing in. Turn a link off any time.</DialogDescription>
        </DialogHeader>

        <section aria-label="Client portal" className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
          <span>
            <span className="block font-medium">Show in the client portal</span>
            <span className="block text-xs text-muted-foreground">Clients of this workspace see the published version under Dashboards, with its own date range.</span>
          </span>
          <Switch
            aria-label="Show in the client portal"
            checked={dash?.portalVisible ?? false}
            disabled={!dash || dash.publishedVersion == null || actions.patch.isPending}
            onCheckedChange={(v) => actions.patch.mutate({ id: dashboardId, portalVisible: v }, { onSuccess: () => toast.success(v ? "Shown in the portal" : "Hidden from the portal"), onError: (e) => toast.error(e.message) })}
          />
        </section>

        <section aria-label="Existing links" className="space-y-2">
          {shares.data?.length === 0 && <p className="text-sm text-muted-foreground">No links yet.</p>}
          {shares.data?.map((s) => (
            <div key={s.id} className="space-y-2 rounded-lg border p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 font-medium"><Link2 className="size-4" /> {s.kind === "embed" ? "Embed" : "Link"}{s.hasPassword ? " · password" : ""}{s.emails.length ? " · invited only" : ""}</span>
                <span className="text-xs text-muted-foreground">{s.viewCount} views{s.expiresAt ? ` · expires ${s.expiresAt.slice(0, 10)}` : ""}</span>
              </div>
              {s.emails.length > 0 && <p className="break-words text-xs text-muted-foreground">{s.emails.join(", ")}</p>}
              <Input readOnly value={urlFor(s)} aria-label="Link" onFocus={(e) => e.currentTarget.select()} />
              <div className="flex flex-wrap gap-2">
                <CopyButton text={urlFor(s)} label="Copy link" />
                {s.kind === "embed" && <CopyButton text={`<iframe src="${urlFor(s)}" style="width:100%;height:720px;border:0" loading="lazy"></iframe>`} label="Copy embed code" />}
                <Button type="button" variant="ghost" size="sm" onClick={() => revoke.mutate(s.id)} disabled={revoke.isPending}><Trash2 /> Turn off</Button>
              </div>
            </div>
          ))}
        </section>

        <form
          className="space-y-3 border-t pt-4"
          aria-label="New link"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          <h3 className="text-sm font-semibold">New link</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Type</Label>
              <Select value={kind} onValueChange={(v) => setKind(v as "link" | "embed")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="link">Public link</SelectItem>
                  <SelectItem value="embed" disabled={!canEmbed}>Embed in a website{canEmbed ? "" : " (Agency plan)"}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Expires</Label>
              <Select value={expiry} onValueChange={(v) => setExpiry(v as typeof expiry)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{EXPIRY.map((e) => <SelectItem key={e.v} value={e.v}>{e.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="share-pw">Password (optional)</Label>
            <PasswordInput id="share-pw" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 6 characters" autoComplete="new-password" />
          </div>
          {kind === "link" && (
            <div className="space-y-1.5">
              <Label htmlFor="share-emails">Invite by email (optional)</Label>
              <Textarea id="share-emails" value={invite} onChange={(e) => setInvite(e.target.value)} placeholder="client@example.com, partner@example.com" rows={2} />
              <p className="text-xs text-muted-foreground">Only these addresses can open the link, with a code emailed to them. They get the link by email now. Turn the link off to remove access.</p>
            </div>
          )}
          {kind === "embed" && (
            <div className="space-y-1.5">
              <Label htmlFor="share-origins">Sites allowed to show it</Label>
              <Textarea id="share-origins" value={origins} onChange={(e) => setOrigins(e.target.value)} placeholder="https://client.example.com" rows={2} />
              <p className="text-xs text-muted-foreground">One address per line. Any other site sees a blank frame.</p>
            </div>
          )}
          <label className="flex items-center justify-between gap-3 text-sm"><span>Let viewers change the date range</span><Switch checked={within} onCheckedChange={setWithin} aria-label="Let viewers change the date range" /></label>
          <label className="flex items-center justify-between gap-3 text-sm"><span>Let viewers use the platform filter</span><Switch checked={filters} onCheckedChange={setFilters} aria-label="Let viewers use the platform filter" /></label>
          <Button type="submit" disabled={create.isPending || (kind === "embed" && !origins.trim()) || (password.length > 0 && password.length < 6)}>Create link</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
