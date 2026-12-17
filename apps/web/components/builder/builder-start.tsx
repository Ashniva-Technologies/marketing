"use client";

import { BUILDER_SPECS, VISIBLE_PLATFORMS, PLATFORM_INFO, newDraft, setupOptions, type BuilderDraft, type Platform, type Values } from "@ashniva/shared";
import { ArrowRight, ChevronDown, CreditCard, Link2, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { useWorkspace } from "@/components/app/workspace-context";
import { PlatformIcon } from "@/components/platform-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdAccounts, useWorkspaceAdAccounts } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { ChoiceInput, choiceTile } from "./fields";

/** Like the platforms' "Create campaign" step: where, which account, which objective. */
export function BuilderStart({ onStart, preset }: { onStart: (draft: BuilderDraft) => void; preset?: { platform: Platform; setup: Values } }) {
  const { workspace, org } = useWorkspace();
  const accounts = useWorkspaceAdAccounts(workspace.id);
  const orgAccounts = useAdAccounts(org.id);
  // Ad accounts in other workspaces of this organization, to point people at the right one.
  const elsewhere = (orgAccounts.data ?? []).filter((a) => a.workspaceId && a.workspaceId !== workspace.id);
  const otherWorkspaces = [...new Map(elsewhere.map((a) => [a.workspaceId!, { id: a.workspaceId!, name: a.workspaceName ?? "another workspace", count: elsewhere.filter((x) => x.workspaceId === a.workspaceId).length }])).values()];
  const [platform, setPlatform] = useState<Platform | null>(preset?.platform ?? null);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [setup, setSetup] = useState<Values>(preset?.setup ?? {});
  const [name, setName] = useState("");
  const [showOthers, setShowOthers] = useState(false);
  // Nothing on this screen is saved yet: a typed name is worth a warning before it goes.
  useUnsavedChanges(name.trim() !== "");

  const byPlatform = (p: Platform) => (accounts.data ?? []).filter((a) => a.platform === p);
  const spec = platform ? BUILDER_SPECS[platform] : null;
  const platformAccounts = platform ? byPlatform(platform) : [];
  const account = platformAccounts.find((a) => a.id === accountId) ?? (platformAccounts.length === 1 ? platformAccounts[0] : undefined);
  const choices = spec ? spec.setup.filter((c) => !c.showIf || c.showIf(setup)) : [];
  const unchosen = choices.find((c) => !setupOptions(c, setup).some((o) => o.value === setup[c.key] && !o.disabled));
  const complete = Boolean(spec && account && !unchosen && name.trim().length >= 2 && !org.locked);
  // Says what's still missing, so a greyed-out Continue never leaves people guessing.
  const missing = !platform ? null : platformAccounts.length === 0 ? `Connect a ${PLATFORM_INFO[platform].name} ad account` : !account ? "Select an ad account" : unchosen ? `Select the ${unchosen.label.toLowerCase()}` : name.trim().length < 2 ? "Name your campaign" : null;
  const locked = Boolean(preset?.platform);
  // Platforms with an ad account here come first; the rest are a click away and lead to connecting them.
  const connected = VISIBLE_PLATFORMS.filter((p) => byPlatform(p).length > 0);
  const others = VISIBLE_PLATFORMS.filter((p) => byPlatform(p).length === 0);
  const othersOpen = showOthers || connected.length === 0;

  if (accounts.isLoading) return <Skeleton className="h-[480px] rounded-xl" />;

  return (
    <Card className="gap-0 py-0 animate-rise">
      <div className="space-y-8 p-5 sm:p-8">
        {org.locked && (
          <div className={NOTICE}>
            <NoticeIcon />
            <div className="min-w-0">
            <div className="font-semibold">Choose a plan to create campaigns.</div>
            <p className="mt-0.5 text-muted-foreground">This organization is read-only until a plan is active, so nothing here can be saved or published yet.</p>
            <Button asChild size="sm" className="mt-3">
              <Link href={`/w/${workspace.id}/settings/billing`}><CreditCard /> Choose a plan</Link>
            </Button>
            </div>
          </div>
        )}
        {platform && platformAccounts.length === 0 && !accounts.isError && (locked || (accounts.data ?? []).length > 0) && (
          <div className={NOTICE}>
            <NoticeIcon />
            <div className="min-w-0">
            {PLATFORM_INFO[platform].availability === "coming_soon" ? (
              <>
                <div className="font-semibold">{PLATFORM_INFO[platform].name} cannot be connected from here yet.</div>
                <p className="mt-0.5 text-muted-foreground">They have not opened an API, so a campaign cannot be created for {PLATFORM_INFO[platform].name} from Ashniva Ads yet.</p>
              </>
            ) : (
              <>
                <div className="font-semibold">Connect a {PLATFORM_INFO[platform].name} ad account first.</div>
                <p className="mt-0.5 text-muted-foreground">
                  Campaigns are created on an ad account, and this workspace has none for {PLATFORM_INFO[platform].name}. Connect one in Integrations, then come back to continue.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/w/${workspace.id}/integrations`}><Link2 /> Go to Integrations</Link>
                  </Button>
                  {org.locked && (
                    <Button asChild size="sm" variant="outline">
                      <Link href={`/w/${workspace.id}/settings/billing`}><CreditCard /> Choose a plan</Link>
                    </Button>
                  )}
                </div>
              </>
            )}
            </div>
          </div>
        )}
        {!locked && (
        <section className="space-y-3">
          <div>
            <h2 className="type-section-title">Where do you want to advertise?</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">You&apos;ll get the same options as in each platform&apos;s own ads manager.</p>
          </div>
          {connected.length > 0 && (
            <div className="stagger grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {connected.map((p) => {
                const count = byPlatform(p).length;
                const active = platform === p;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      setPlatform(p);
                      setAccountId(null);
                      setSetup({});
                    }}
                    className={cn("flex min-w-0 items-center gap-3 p-3.5", choiceTile(active))}
                  >
                    <PlatformIcon platform={p} size="md" />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold">{PLATFORM_INFO[p].name}</span>
                      <span className="block truncate text-xs text-muted-foreground">{count} ad {count === 1 ? "account" : "accounts"}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          {others.length > 0 && (
            <div className="space-y-2.5">
              {connected.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setShowOthers((v) => !v)}
                  aria-expanded={showOthers}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-semibold text-muted-foreground outline-none transition-colors duration-200 hover:bg-sunken hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  <ChevronDown className={cn("size-4 transition-transform duration-200 ease-soft", showOthers && "rotate-180")} />
                  {showOthers ? "Hide other platforms" : `Connect another platform (${others.length} more)`}
                </button>
              ) : (
                <p className="text-sm text-muted-foreground">No platform is connected to this workspace yet. Pick one to connect it first.</p>
              )}
              {othersOpen && (
                <div className="stagger grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {others.map((p) =>
                    PLATFORM_INFO[p].availability === "coming_soon" ? (
                      <div key={p} className="flex min-w-0 items-center gap-3 rounded-xl border border-dashed border-input bg-sunken/60 p-3.5 opacity-70">
                        <PlatformIcon platform={p} size="md" />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold">{PLATFORM_INFO[p].name}</span>
                          <span className="block truncate text-xs text-muted-foreground">Coming soon</span>
                        </span>
                      </div>
                    ) : (
                      <Link key={p} href={`/w/${workspace.id}/integrations`} className="flex min-w-0 items-center gap-3 rounded-xl border border-dashed border-input bg-card/60 p-3.5 outline-none transition-[translate,box-shadow,border-color,background-color] duration-200 ease-soft hover:-translate-y-0.5 hover:border-primary/45 hover:bg-card hover:shadow-soft-3 focus-visible:ring-[3px] focus-visible:ring-ring/50">
                        <PlatformIcon platform={p} size="md" />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold">{PLATFORM_INFO[p].name}</span>
                          <span className="flex items-center gap-1 truncate text-xs font-semibold text-primary"><Link2 className="size-3" /> Connect</span>
                        </span>
                      </Link>
                    ),
                  )}
                </div>
              )}
            </div>
          )}
          {(accounts.data ?? []).length === 0 && (
            <div className={NOTICE}>
            <NoticeIcon />
            <div className="min-w-0">
              <div className="font-semibold">The “{workspace.name}” workspace has no ad accounts yet.</div>
              <p className="mt-0.5 text-muted-foreground">
                Campaigns are created on an ad account, so add one to this workspace{otherWorkspaces.length ? ", or switch to a workspace that has them" : ""}.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {otherWorkspaces.map((w) => (
                  <Button key={w.id} asChild size="sm">
                    <Link href={`/w/${w.id}/campaigns/new`}>Switch to {w.name} ({w.count} {w.count === 1 ? "account" : "accounts"})</Link>
                  </Button>
                ))}
                <Button asChild size="sm" variant="outline">
                  <Link href={`/w/${workspace.id}/integrations`}><Link2 /> Add or assign ad accounts</Link>
                </Button>
              </div>
            </div>
            </div>
          )}
        </section>
        )}

        {spec && platformAccounts.length > 1 && (
          <section className="space-y-3 animate-rise">
            <Label className="text-[15px] font-bold">Ad account</Label>
            <div className="stagger grid gap-3 sm:grid-cols-2">
              {platformAccounts.map((a) => (
                <button key={a.id} type="button" onClick={() => setAccountId(a.id)} className={cn("min-w-0 px-3.5 py-3 text-sm", choiceTile(account?.id === a.id))}>
                  <span className="block truncate font-semibold">{a.name}</span>
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground tabular">{a.currency} · {a.externalId}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {spec &&
          choices.map((c) => (
            <section key={c.key} className="space-y-3 animate-rise">
              <div>
                <h3 className="text-[15px] font-bold tracking-[-0.01em]">{c.label}</h3>
                <p className="mt-0.5 text-sm text-muted-foreground">{c.description}</p>
              </div>
              <ChoiceInput
                id={`setup-${c.key}`}
                type="cards"
                options={setupOptions(c, setup)}
                value={String(setup[c.key] ?? "")}
                onChange={(v) => {
                  // Later choices depend on earlier ones, so reset them.
                  const idx = spec.setup.findIndex((x) => x.key === c.key);
                  const next: Values = {};
                  for (const x of spec.setup.slice(0, idx)) next[x.key] = setup[x.key];
                  next[c.key] = v;
                  setSetup(next);
                }}
              />
            </section>
          ))}

        {spec && account && (
          <section className="max-w-md space-y-2 animate-rise">
            <Label htmlFor="campaign-name" className="text-[15px] font-bold">Campaign name</Label>
            <Input id="campaign-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Festive Sale 2026" />
          </section>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-b-xl border-t bg-sunken px-5 py-4 sm:px-8">
        <span className="min-w-0 text-xs text-muted-foreground">
          {platform && account ? (
            <>
              {PLATFORM_INFO[platform].name} · {account.name}
              {account.sample && <Badge variant="info" className="ml-2 text-[10px]">Sample account</Badge>}
            </>
          ) : platform ? (
            PLATFORM_INFO[platform].name
          ) : (
            "Choose a platform to begin"
          )}
        </span>
        <div className="ml-auto flex items-center gap-3">
          {org.locked ? (
            <span className="hidden text-xs text-muted-foreground sm:inline">Choose a plan to continue</span>
          ) : (
            missing && <span className="hidden text-xs text-muted-foreground sm:inline">{missing} to continue</span>
          )}
          <Button disabled={!complete} onClick={() => spec && account && onStart(newDraft(spec, account.id, setup, name.trim()))}>
            Continue <ArrowRight />
          </Button>
        </div>
      </div>
    </Card>
  );
}

const NOTICE = "flex gap-3 rounded-xl border border-warning/40 bg-warning-soft p-4 text-sm animate-rise";

function NoticeIcon() {
  return (
    <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-card text-warning shadow-soft-1">
      <TriangleAlert className="size-[18px]" />
    </span>
  );
}
