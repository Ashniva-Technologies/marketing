"use client";

import {
  PORTAL_WIDGETS,
  planHasFeature,
  type PortalAdminDTO,
  type PortalDomainDTO,
  type PortalSettingsDTO,
  type PortalWidget,
} from "@ashniva/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Copy, Globe, ImagePlus, Loader2, Mail, RefreshCw, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { ErrorState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { FormField } from "@/components/form-field";
import { NoAccess } from "@/components/settings/no-access";
import { SettingsCard } from "@/components/settings/settings-card";
import { UpgradeCard } from "@/components/settings/upgrade-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { api, apiUpload } from "@/lib/api";
import { copyText } from "@/lib/clipboard";
import { toastError } from "@/lib/forms";

/** Settings → Client portal: the agency's branded portal on its own domain. */
export default function PortalSettingsPage() {
  const { org, workspace, can } = useWorkspace();
  const allowed = can("org:update") && planHasFeature(org.plan, "white_label");
  const key = ["portal-admin", org.id];
  const data = useQuery({ queryKey: key, queryFn: () => api<PortalAdminDTO>(`/orgs/${org.id}/portal`), enabled: allowed });

  if (!can("org:update")) return <NoAccess what="the client portal" />;
  if (!planHasFeature(org.plan, "white_label")) {
    return <UpgradeCard feature="white_label" name="The client portal" workspaceId={workspace.id} description="Give each client a portal on your own domain, with your logo and colours, showing only the numbers you choose." />;
  }
  if (data.isError) return <ErrorState message={data.error.message} onRetry={() => data.refetch()} />;
  if (!data.data) {
    return (
      <div role="status" aria-busy="true" aria-label="Loading" className="space-y-4">
        <Skeleton className="h-64 rounded-xl" />
        <Skeleton className="h-40 rounded-xl" />
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <PortalSettingsCard orgId={org.id} data={data.data} queryKey={key} />
      <DomainsCard orgId={org.id} data={data.data} queryKey={key} />
      <WorkspacesCard orgId={org.id} data={data.data} queryKey={key} />
      <ClientsCard orgId={org.id} data={data.data} />
    </div>
  );
}

type CardProps = { orgId: string; data: PortalAdminDTO; queryKey: unknown[] };

function PortalSettingsCard({ orgId, data, queryKey }: CardProps) {
  const queryClient = useQueryClient();
  const [s, setS] = useState<PortalSettingsDTO>(data.settings);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  // Saved settings changed on the server (save, refetch): start editing from them.
  const [base, setBase] = useState(data.settings);
  if (base !== data.settings) {
    setBase(data.settings);
    setS(data.settings);
  }
  const set = <K extends keyof PortalSettingsDTO>(k: K, v: PortalSettingsDTO[K]) => setS((prev) => ({ ...prev, [k]: v }));
  const validAccent = !s.accentColor || /^#[0-9a-fA-F]{6}$/.test(s.accentColor);

  async function save() {
    setSaving(true);
    try {
      await api(`/orgs/${orgId}/portal/settings`, { method: "PUT", body: { ...s, faviconUrl: undefined } });
      await queryClient.invalidateQueries({ queryKey });
      toast.success("Portal settings saved");
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  }

  async function upload(file: File) {
    if (!["image/png", "image/jpeg"].includes(file.type)) return toast.error("Icons must be PNG or JPG.");
    if (file.size > 512 * 1024) return toast.error("That icon is over 512 KB.");
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      await apiUpload(`/orgs/${orgId}/portal/favicon`, form);
      await queryClient.invalidateQueries({ queryKey });
      toast.success("Icon updated");
    } catch (err) {
      toastError(err);
    } finally {
      setUploading(false);
    }
  }

  return (
    <SettingsCard
      title="Client portal"
      description={
        <>
          Your clients sign in on your own domain and see your logo ({data.branding.logoUrl ? "set" : "not set"}) and colour from Branding, plus the settings below.
        </>
      }
      footer={
        <Button size="sm" onClick={save} loading={saving} disabled={!validAccent}>
          Save portal settings
        </Button>
      }
    >
      <div className="space-y-5">
        <label className="flex items-center justify-between gap-4">
          <span>
            <span className="block text-sm font-semibold">Portal is on</span>
            <span className="block text-[0.8125rem] text-muted-foreground">When off, your portal domains show “This portal isn&apos;t available”.</span>
          </span>
          <Switch checked={s.enabled} onCheckedChange={(v) => set("enabled", v)} aria-label="Portal is on" />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="portal-app-name" label="App name" hint="Browser tab, installed app and emails. Empty = your brand name.">
            <Input id="portal-app-name" value={s.appName ?? ""} maxLength={60} placeholder={data.branding.name} onChange={(e) => set("appName", e.target.value || null)} />
          </FormField>
          <FormField id="portal-sender" label="Email sender name" hint="Who sign-in emails appear to come from.">
            <Input id="portal-sender" value={s.emailSenderName ?? ""} maxLength={60} placeholder={data.branding.name} onChange={(e) => set("emailSenderName", e.target.value || null)} />
          </FormField>
          <FormField id="portal-support-email" label="Support email">
            <Input id="portal-support-email" type="email" value={s.supportEmail ?? ""} placeholder="help@youragency.com" onChange={(e) => set("supportEmail", e.target.value || null)} />
          </FormField>
          <FormField id="portal-support-url" label="Support link">
            <Input id="portal-support-url" type="url" value={s.supportUrl ?? ""} placeholder="https://youragency.com/contact" onChange={(e) => set("supportUrl", e.target.value || null)} />
          </FormField>
          <FormField id="portal-accent" label="Accent colour" hint="Optional second colour." error={validAccent ? undefined : { message: "Use a hex colour like #3b5bdb" }}>
            <Input id="portal-accent" className="font-mono" maxLength={7} value={s.accentColor ?? ""} placeholder="#3b5bdb" onChange={(e) => set("accentColor", e.target.value || null)} />
          </FormField>
          <div className="space-y-2">
            <span className="text-[13px] font-semibold">Icon (favicon and installed app)</span>
            <div className="flex items-center gap-3">
              <div className="flex size-12 items-center justify-center rounded-xl border border-dashed border-input bg-sunken">
                {s.faviconUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={s.faviconUrl} alt="Icon" className="max-h-9 max-w-9 object-contain" />
                ) : (
                  <Globe className="size-5 text-muted-foreground" aria-hidden />
                )}
              </div>
              <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()} disabled={uploading}>
                {uploading ? <Loader2 className="animate-spin" /> : <ImagePlus />} {s.faviconUrl ? "Replace" : "Upload"}
              </Button>
              <input ref={fileRef} type="file" accept="image/png,image/jpeg" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ""; }} />
            </div>
            <p className="text-xs text-muted-foreground">Square PNG, 512×512, under 512 KB.</p>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex items-center gap-2.5 text-sm">
            <Checkbox checked={s.allowPassword} onCheckedChange={(v) => set("allowPassword", v === true)} />
            Sign in with password
          </label>
          <label className="flex items-center gap-2.5 text-sm">
            <Checkbox checked={s.allowMagicLink} onCheckedChange={(v) => set("allowMagicLink", v === true)} />
            Sign in with an emailed link
          </label>
          <label className="flex items-center gap-2.5 text-sm sm:col-span-2">
            <Checkbox checked={s.hidePoweredBy} disabled={!data.canHidePoweredBy} onCheckedChange={(v) => set("hidePoweredBy", v === true)} />
            Hide “Powered by Ashniva Ads”
            {!data.canHidePoweredBy && <Badge variant="outline">Agency plan</Badge>}
          </label>
        </div>
      </div>
    </SettingsCard>
  );
}

function DomainsCard({ orgId, data, queryKey }: CardProps) {
  const queryClient = useQueryClient();
  const [hostname, setHostname] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  async function run(id: string, fn: () => Promise<unknown>, done?: string) {
    setBusy(id);
    try {
      await fn();
      await queryClient.invalidateQueries({ queryKey });
      if (done) toast.success(done);
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
    }
  }

  return (
    <SettingsCard title="Custom domains" description="Add a subdomain you own, such as reports.youragency.com. Clients open the portal there.">
      <div className="space-y-4">
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            void run("add", () => api(`/orgs/${orgId}/portal/domains`, { method: "POST", body: { hostname } }).then(() => setHostname("")), "Domain added");
          }}
        >
          <Input aria-label="Domain" value={hostname} onChange={(e) => setHostname(e.target.value)} placeholder="reports.youragency.com" />
          <Button type="submit" size="sm" className="h-10 shrink-0" loading={busy === "add"} disabled={!hostname.trim()}>
            Add domain
          </Button>
        </form>
        {data.domains.length === 0 ? (
          <p className="text-sm text-muted-foreground">No domains yet.</p>
        ) : (
          <ul className="space-y-3">
            {data.domains.map((d) => (
              <DomainRow key={d.id} d={d} busy={busy === d.id} onVerify={() => run(d.id, () => api(`/orgs/${orgId}/portal/domains/${d.id}/verify`, { method: "POST" }))} onRemove={() => run(d.id, () => api(`/orgs/${orgId}/portal/domains/${d.id}`, { method: "DELETE" }), "Domain removed")} />
            ))}
          </ul>
        )}
      </div>
    </SettingsCard>
  );
}

function CopyRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[110px_minmax(0,1fr)_auto] sm:items-center sm:gap-3">
      <span className="text-xs font-semibold text-muted-foreground">{label}</span>
      <code className="min-w-0 truncate rounded-md bg-muted px-2 py-1 font-mono text-xs">{value}</code>
      <Button size="icon" variant="ghost" className="size-8" aria-label={`Copy ${label}`} onClick={() => void copyText(value).then(() => toast.success("Copied"))}>
        <Copy />
      </Button>
    </div>
  );
}

function DomainRow({ d, busy, onVerify, onRemove }: { d: PortalDomainDTO; busy: boolean; onVerify: () => void; onRemove: () => void }) {
  return (
    <li className="space-y-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-semibold">{d.hostname}</span>
          {d.verified ? (
            <Badge className="gap-1">
              <CheckCircle2 className="size-3" /> Verified
            </Badge>
          ) : (
            <Badge variant="outline">Not verified</Badge>
          )}
        </div>
        <div className="flex gap-1">
          {!d.verified && (
            <Button size="sm" variant="outline" onClick={onVerify} disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />} Check DNS
            </Button>
          )}
          <Button size="sm" variant="ghost" className="text-muted-foreground hover:text-destructive" onClick={onRemove} disabled={busy} aria-label={`Remove ${d.hostname}`}>
            <Trash2 />
          </Button>
        </div>
      </div>
      {!d.verified && (
        <div className="space-y-2 text-sm">
          <p className="text-muted-foreground">Add these two records at your DNS provider, then press Check DNS.</p>
          <CopyRow label="TXT name" value={d.txtName} />
          <CopyRow label="TXT value" value={d.txtValue} />
          <CopyRow label={`CNAME ${d.hostname.split(".")[0]}`} value={d.cnameTarget} />
          {d.lastError && <p className="text-sm text-destructive">{d.lastError}</p>}
        </div>
      )}
      {d.verified && <p className="text-xs text-muted-foreground">Keep the CNAME pointing at {d.cnameTarget}. HTTPS is set up on the server (see DEPLOY.md).</p>}
    </li>
  );
}

function WorkspacesCard({ orgId, data, queryKey }: CardProps) {
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState<string | null>(null);

  async function update(id: string, enabled: boolean, widgets: PortalWidget[]) {
    setSaving(id);
    try {
      await api(`/orgs/${orgId}/portal/workspaces/${id}`, { method: "PUT", body: { enabled, widgets } });
      await queryClient.invalidateQueries({ queryKey });
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(null);
    }
  }

  return (
    <SettingsCard title="What each client sees" description="Turn a workspace on to show it in the portal, then pick its cards. Clients only see workspaces they are assigned to (Settings → Team, role Client).">
      <ul className="-my-3 divide-y">
        {data.workspaces.map((w) => (
          <li key={w.id} className="space-y-3 py-4">
            <label className="flex items-center justify-between gap-4">
              <span className="font-semibold">{w.name}</span>
              <Switch checked={w.enabled} disabled={saving === w.id} onCheckedChange={(v) => void update(w.id, v, w.widgets)} aria-label={`Show ${w.name} in the portal`} />
            </label>
            {w.enabled && (
              <div className="grid gap-2 sm:grid-cols-2">
                {PORTAL_WIDGETS.map((c) => (
                  <label key={c.key} className="flex items-start gap-2.5 text-sm">
                    <Checkbox
                      className="mt-0.5"
                      checked={w.widgets.includes(c.key)}
                      disabled={saving === w.id}
                      onCheckedChange={(v) => void update(w.id, true, v === true ? [...w.widgets, c.key] : w.widgets.filter((x) => x !== c.key))}
                    />
                    <span>
                      <span className="font-medium">{c.label}</span>
                      <span className="block text-xs text-muted-foreground">{c.description}</span>
                    </span>
                  </label>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
    </SettingsCard>
  );
}

function ClientsCard({ orgId, data }: { orgId: string; data: PortalAdminDTO }) {
  const [sending, setSending] = useState<string | null>(null);
  const verified = data.domains.some((d) => d.verified);

  async function send(userId: string) {
    setSending(userId);
    try {
      await api(`/orgs/${orgId}/portal/send-link`, { method: "POST", body: { userId } });
      toast.success("Sign-in link sent");
    } catch (err) {
      toastError(err);
    } finally {
      setSending(null);
    }
  }

  return (
    <SettingsCard title="Who can sign in" description="Members who can open at least one workspace in the portal. Invite clients from Settings → Team with the Client role.">
      {data.clients.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nobody yet. Turn on a workspace above and invite a client to it.</p>
      ) : (
        <ul className="-my-2 divide-y">
          {data.clients.map((c) => (
            <li key={c.userId} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold">
                  {c.name} <span className="font-normal text-muted-foreground">· {c.role.toLowerCase()}</span>
                </div>
                <div className="truncate text-xs text-muted-foreground">{c.email}</div>
              </div>
              <Button size="sm" variant="outline" disabled={!verified || !data.settings.enabled || !data.settings.allowMagicLink || sending === c.userId} onClick={() => void send(c.userId)}>
                {sending === c.userId ? <Loader2 className="animate-spin" /> : <Mail />} Send sign-in link
              </Button>
            </li>
          ))}
        </ul>
      )}
    </SettingsCard>
  );
}
