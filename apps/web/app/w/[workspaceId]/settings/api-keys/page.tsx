"use client";

import { BRAND, planHasFeature } from "@ashniva/shared";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Info, KeyRound, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { copyText } from "@/lib/clipboard";
import { EmptyState, LoadingState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { FormField } from "@/components/form-field";
import { NoAccess } from "@/components/settings/no-access";
import { UpgradeCard } from "@/components/settings/upgrade-card";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { useCatalog } from "@/lib/catalog";
import { timeAgo } from "@/lib/format";
import { toastError } from "@/lib/forms";
import { qk2, useApiKeys } from "@/lib/queries";

export default function ApiKeysPage() {
  const { org, workspace, can, me } = useWorkspace();
  useCatalog();
  const allowed = planHasFeature(org.plan, "public_api") && can("org:update");
  const keys = useApiKeys(org.id, allowed);
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  if (!can("org:update")) return <NoAccess what="developer API keys" />;
  if (!allowed) {
    return (
      <UpgradeCard
        feature="public_api"
        workspaceId={workspace.id}
        description="Pull campaigns and performance into your own dashboards, BI tools or data warehouse with a REST API."
      />
    );
  }

  async function create() {
    setBusy(true);
    try {
      const res = await api<{ secret: string }>(`/orgs/${org.id}/api-keys`, { method: "POST", body: { name } });
      setSecret(res.secret);
      setName("");
      await queryClient.invalidateQueries({ queryKey: qk2.apiKeys(org.id) });
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    try {
      await api(`/orgs/${org.id}/api-keys/${id}`, { method: "DELETE" });
      toast.success("API key revoked");
      await queryClient.invalidateQueries({ queryKey: qk2.apiKeys(org.id) });
    } catch (err) {
      toastError(err);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3 rounded-xl border border-info/25 bg-info-soft/60 px-4 py-3 text-sm">
        <Info className="mt-0.5 size-4 shrink-0 text-info" aria-hidden />
        <p className="text-muted-foreground">
          These keys let your own tools <strong className="font-semibold text-foreground">read data out of {BRAND.name}</strong> (Looker Studio, Power BI, scripts). You
          don&apos;t need them to connect Meta, Google or other ad platforms: that&apos;s a normal sign-in on{" "}
          <Link href={`/w/${workspace.id}/integrations`} className="font-semibold text-primary underline-offset-4 hover:underline">Integrations</Link>.
          {me.user.isSuperAdmin && (
            <>
              {" "}Platform app keys (Meta App ID, Google OAuth client…) go in{" "}
              <Link href="/admin?tab=keys" className="font-semibold text-primary underline-offset-4 hover:underline">Admin → API keys</Link>.
            </>
          )}
        </p>
      </div>
      <Card className="gap-0 py-0">
        <CardHeader className="border-b pt-5 pb-4">
          <CardTitle>Developer API keys</CardTitle>
          <CardDescription>
            Read-only access to campaigns and metrics for every workspace in {org.name}.{" "}
            <Link href="/docs/api" target="_blank" className="font-semibold text-primary underline-offset-4 hover:underline">API reference</Link>
          </CardDescription>
          <CardAction>
            <Button size="sm" onClick={() => setCreating(true)}><Plus /> New key</Button>
          </CardAction>
        </CardHeader>
        {keys.isPending ? (
          <LoadingState variant="table" rows={2} label="Loading API keys" />
        ) : keys.data?.length === 0 ? (
          <EmptyState icon={KeyRound} title="No API keys" description="Create a key to connect Looker Studio, Power BI, a data warehouse or your own scripts." />
        ) : (
          <ul className="stagger divide-y">
            {keys.data?.map((k) => (
              <li key={k.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5 sm:flex-nowrap sm:px-6">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-lilac-soft text-lilac-ink">
                  <KeyRound className="size-4" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{k.name}</div>
                  <div className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                    <span className="rounded bg-sunken px-1 font-mono">{k.prefix}…</span> · created {timeAgo(k.createdAt)}
                    {k.createdBy && ` by ${k.createdBy}`} · {k.lastUsedAt ? `last used ${timeAgo(k.lastUsedAt)}` : "never used"}
                  </div>
                </div>
                <Button size="sm" variant="ghost" className="text-destructive hover:bg-destructive-soft hover:text-destructive" onClick={() => revoke(k.id)}>
                  <Trash2 /> Revoke
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Dialog
        open={creating}
        onOpenChange={(o) => {
          setCreating(o);
          if (!o) setSecret(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{secret ? "Copy your API key" : "New API key"}</DialogTitle>
            <DialogDescription>
              {secret ? "This is the only time the full key is shown. Store it somewhere safe." : "Name the key after where it'll be used."}
            </DialogDescription>
          </DialogHeader>
          {secret ? (
            <div className="flex gap-2">
              <Input value={secret} readOnly className="font-mono text-xs" onFocus={(e) => e.target.select()} />
              <Button
                variant="outline"
                size="icon"
                className="shrink-0"
                aria-label={copied ? "Copied" : "Copy API key"}
                onClick={async () => {
                  if (!(await copyText(secret))) return void toast.error("Couldn't copy here", { description: "Select the text and copy it yourself." });
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              >
                {copied ? <Check className="text-success animate-rise" /> : <Copy />}
              </Button>
            </div>
          ) : (
            <FormField id="key-name" label="Name">
              <Input id="key-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Looker Studio" autoFocus />
            </FormField>
          )}
          <DialogFooter>
            {secret ? (
              <Button onClick={() => { setCreating(false); setSecret(null); }}>Done</Button>
            ) : (
              <Button onClick={create} loading={busy} disabled={name.trim().length < 2}>
                Create key
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
