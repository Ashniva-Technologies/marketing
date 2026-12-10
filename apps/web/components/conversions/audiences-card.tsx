"use client";

import {
  AUDIENCE_PRESETS,
  AUDIENCE_PRESET_INFO,
  AUDIENCE_SYNC_HOURS,
  META_AUDIENCE_MIN,
  type AudienceDTO,
  type AudiencePreset,
} from "@ashniva/shared";
import { AlertTriangle, History, Pause, Play, RefreshCw, Trash2, Users } from "lucide-react";
import { useState } from "react";
import { EmptyState, ErrorState, LoadingState } from "@/components/app/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useAudienceActions, useAudiences, useAudienceSyncs } from "./audiences-api";

const whole = (v: number) => Math.round(v).toLocaleString("en-IN");
const platformName = (p: string) => (p === "GOOGLE" ? "Google Ads" : "Meta");

/**
 * Ad audiences on the Conversions page: customer lists from lead stages and site visits, kept in step on
 * Meta (Custom Audiences) and Google Ads (Customer Match) every few hours. Only hashed contact details leave.
 */
export function AudiencesCard({ workspaceId, canConfigure, canSync }: { workspaceId: string; canConfigure: boolean; canSync: boolean }) {
  const overview = useAudiences(workspaceId);
  const [creating, setCreating] = useState(false);
  const data = overview.data;
  if (data && !data.available) return null;

  return (
    <SectionCard
      rise
      title="Ad audiences"
      description={`Lists of your best (and worst) leads, kept up to date on Meta and Google every ${AUDIENCE_SYNC_HOURS} hours. Target them, build lookalikes, or exclude bad leads. Only hashed emails and phone numbers are sent.`}
      action={canConfigure && data && data.accounts.length > 0 && !creating ? <Button size="sm" onClick={() => setCreating(true)}><Users /> New audience</Button> : undefined}
    >
      {overview.isError ? (
        <ErrorState message={overview.error.message} onRetry={() => overview.refetch()} />
      ) : !data ? (
        <LoadingState label="Loading audiences" />
      ) : (
        <div className="space-y-4">
          {creating && <CreateAudience workspaceId={workspaceId} accounts={data.accounts} onDone={() => setCreating(false)} />}
          {data.accounts.length === 0 ? (
            <EmptyState icon={Users} title="No Meta or Google Ads account" description="Connect one to this workspace to create audiences." />
          ) : data.audiences.length === 0 && !creating ? (
            <EmptyState icon={Users} title="No audiences yet" description={canConfigure ? "Start from a preset: won customers, qualified leads, bad leads to exclude, or pricing-page visitors." : "An owner or admin can create audiences."} />
          ) : (
            <ul className="divide-y rounded-xl border">
              {data.audiences.map((a) => <AudienceRow key={a.id} workspaceId={workspaceId} audience={a} canConfigure={canConfigure} canSync={canSync} />)}
            </ul>
          )}
        </div>
      )}
    </SectionCard>
  );
}

function CreateAudience({ workspaceId, accounts, onDone }: { workspaceId: string; accounts: { id: string; name: string; platform: string; sample: boolean }[]; onDone: () => void }) {
  const { create } = useAudienceActions(workspaceId);
  const [preset, setPreset] = useState<AudiencePreset>("won");
  const [picked, setPicked] = useState<string[]>(accounts.slice(0, 1).map((a) => a.id));
  const [path, setPath] = useState("/pricing");
  const [days, setDays] = useState(30);
  const [privacy, setPrivacy] = useState(false);
  const site = AUDIENCE_PRESET_INFO[preset].site;
  const validPath = !site || /^\/\S{0,199}$/.test(path);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  return (
    <form
      className="space-y-4 rounded-xl border bg-sunken/40 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        create.mutate(
          { preset, adAccountIds: picked, privacyAccepted: true, definition: site ? { path, days } : {} },
          { onSuccess: onDone },
        );
      }}
    >
      <fieldset className="grid gap-2 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">Start from</legend>
        {AUDIENCE_PRESETS.map((p) => (
          <label key={p} className={cn("flex cursor-pointer items-start gap-2 rounded-lg border bg-card p-3 text-sm", preset === p && "border-primary ring-1 ring-primary")}>
            <input type="radio" name="preset" className="mt-1" checked={preset === p} onChange={() => setPreset(p)} />
            <span>
              <span className="font-semibold">{AUDIENCE_PRESET_INFO[p].name}</span>
              <span className="block text-[0.8125rem] text-muted-foreground">{AUDIENCE_PRESET_INFO[p].description}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {site && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span>Page address contains</span>
            <Input aria-label="Page path" className="w-44" value={path} onChange={(e) => setPath(e.target.value)} />
            <span>in the last</span>
            <Input aria-label="Days" type="number" min={1} max={180} className="w-20" value={days} onChange={(e) => setDays(Math.max(1, Math.min(180, Number(e.target.value) || 30)))} />
            <span>days</span>
          </div>
          <p className="flex items-start gap-1.5 text-[0.8125rem] text-muted-foreground">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden />
            Only visitors who typed their email into a form on your tracked site can be included: Ashniva keeps just a hash of it, and anonymous visitors have nothing to match. Phone numbers from the site can&apos;t be used (they are stored without a country code), and on Google a Gmail address typed with dots may not match.
          </p>
        </div>
      )}

      <fieldset className="space-y-1.5">
        <legend className="mb-1 text-sm font-semibold">Send to</legend>
        {accounts.map((a) => (
          <label key={a.id} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={picked.includes(a.id)} onChange={() => toggle(a.id)} />
            <Badge variant={a.platform === "GOOGLE" ? "info" : "violet"}>{platformName(a.platform)}</Badge>
            {a.name}
            {a.sample && <Badge variant="secondary">Sample</Badge>}
          </label>
        ))}
      </fieldset>

      <label className="flex items-start gap-2 text-[0.8125rem] text-muted-foreground">
        <input className="mt-1" type="checkbox" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} />
        My privacy policy covers sharing customer data (hashed emails and phone numbers) with these ad platforms for advertising.
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!privacy || picked.length === 0 || !validPath || create.isPending}>Create audience</Button>
        <Button type="button" variant="outline" onClick={onDone}>Cancel</Button>
      </div>
    </form>
  );
}

function AudienceRow({ workspaceId, audience: a, canConfigure, canSync }: { workspaceId: string; audience: AudienceDTO; canConfigure: boolean; canSync: boolean }) {
  const actions = useAudienceActions(workspaceId);
  const [showLog, setShowLog] = useState(false);
  const tooSmall = a.platform === "META" && a.lastSyncAt != null && a.size < META_AUDIENCE_MIN;
  const status = !a.enabled ? (
    <Badge variant="secondary" dot>Off</Badge>
  ) : a.pausedAt ? (
    <Badge variant="destructive" dot>Paused</Badge>
  ) : a.lastSyncStatus === "FAILED" ? (
    <Badge variant="destructive" dot>Last sync failed</Badge>
  ) : a.lastSyncStatus === "SKIPPED" ? (
    <Badge variant="warning" dot>Skipped</Badge>
  ) : a.lastSyncAt ? (
    <Badge variant="success" dot>Synced</Badge>
  ) : (
    <Badge variant="info" dot>Waiting for first sync</Badge>
  );

  return (
    <li className="space-y-2 p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{a.name}</span>
            <Badge variant={a.platform === "GOOGLE" ? "info" : "violet"}>{platformName(a.platform)}</Badge>
            {AUDIENCE_PRESET_INFO[a.preset].exclude && <Badge variant="warning">Use as exclusion</Badge>}
            {a.simulated && <Badge variant="secondary">Sample</Badge>}
            {status}
          </div>
          <p className="text-[0.8125rem] text-muted-foreground">
            {a.adAccountName ?? "Removed account"} · <span className="font-semibold text-foreground">{whole(a.size)}</span> {a.size === 1 ? "person" : "people"} uploaded
            {a.lastSyncAt && <> · synced {timeAgo(a.lastSyncAt)}</>}
          </p>
          {tooSmall && (
            <p className="text-[0.8125rem] text-warning">Meta needs at least {META_AUDIENCE_MIN} matched people before this audience can be used in an ad set.</p>
          )}
          {a.pausedAt && <p className="text-[0.8125rem] text-destructive">Syncing paused after repeated failures: {a.pauseReason}</p>}
          {!a.pausedAt && a.lastSyncStatus !== "SUCCESS" && a.lastSyncError && <p className="text-[0.8125rem] text-destructive">{a.lastSyncError}</p>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {canSync && a.enabled && (
            <Button size="sm" variant="outline" disabled={actions.sync.isPending} onClick={() => actions.sync.mutate(a.id)}>
              <RefreshCw className={cn(actions.sync.isPending && "animate-spin")} /> {a.pausedAt ? "Resume and sync" : "Sync now"}
            </Button>
          )}
          {canConfigure && (
            <Button size="sm" variant="ghost" aria-label={a.enabled ? "Turn syncing off" : "Turn syncing on"} disabled={actions.toggle.isPending} onClick={() => actions.toggle.mutate({ id: a.id, enabled: !a.enabled })}>
              {a.enabled ? <Pause /> : <Play />}
            </Button>
          )}
          <Button size="sm" variant="ghost" aria-label="Sync log" aria-expanded={showLog} onClick={() => setShowLog((v) => !v)}><History /></Button>
          {canConfigure && (
            <Button
              size="sm"
              variant="ghost"
              aria-label="Remove audience"
              disabled={actions.remove.isPending}
              onClick={() => {
                if (window.confirm(`Stop syncing "${a.name}"? The list stays on ${platformName(a.platform)}; you can delete it there.`)) actions.remove.mutate(a.id);
              }}
            >
              <Trash2 />
            </Button>
          )}
        </div>
      </div>
      {showLog && <SyncLog workspaceId={workspaceId} id={a.id} />}
    </li>
  );
}

function SyncLog({ workspaceId, id }: { workspaceId: string; id: string }) {
  const log = useAudienceSyncs(workspaceId, id);
  if (log.isError) return <p className="text-sm text-destructive">{log.error.message}</p>;
  if (!log.data) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (!log.data.length) return <p className="text-sm text-muted-foreground">No syncs yet.</p>;
  return (
    <table className="w-full text-[0.8125rem]">
      <thead className="text-left text-muted-foreground">
        <tr><th className="py-1 font-medium">When</th><th className="font-medium">Outcome</th><th className="text-right font-medium">Added</th><th className="text-right font-medium">Removed</th><th className="text-right font-medium">Size</th></tr>
      </thead>
      <tbody>
        {log.data.map((r) => (
          <tr key={r.id} className="border-t align-top">
            <td className="py-1">{timeAgo(r.startedAt)}</td>
            <td className={cn(r.status === "FAILED" && "text-destructive")}>{r.status === "SUCCESS" ? "Synced" : r.status === "FAILED" ? `Failed: ${r.error}` : `Skipped: ${r.error}`}</td>
            <td className="text-right tabular-nums">{whole(r.added)}</td>
            <td className="text-right tabular-nums">{whole(r.removed)}</td>
            <td className="text-right tabular-nums">{whole(r.size)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
