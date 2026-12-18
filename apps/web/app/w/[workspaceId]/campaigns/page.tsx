"use client";

import { PLATFORM_INFO, isPlatformShown, type EntityStatus, type Platform } from "@ashniva/shared";
import { Megaphone, Plug, Plus, Search, WandSparkles, X } from "lucide-react";
import Link from "next/link";
import { useDeferredValue, useMemo, useState } from "react";
import { AnimatedNumber } from "@/components/animated-number";
import { DateRangePicker } from "@/components/app/date-range-picker";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, ErrorState, LoadingState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { DraftsList } from "@/components/builder/drafts-list";
import { CampaignsTable } from "@/components/campaigns/campaigns-table";
import { FxNote } from "@/components/campaigns/fx-note";
import { PlatformIcon } from "@/components/platform-icon";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { money, moneyCompact, multiple, number } from "@/lib/format";
import { useCampaigns, useWorkspaceAdAccounts } from "@/lib/queries";
import { cn } from "@/lib/utils";

const ALL = "all";

export default function CampaignsPage() {
  const { workspace, can } = useWorkspace();
  const [search, setSearch] = useState("");
  const [platform, setPlatform] = useState<Platform | typeof ALL>(ALL);
  const [status, setStatus] = useState<EntityStatus | typeof ALL>(ALL);
  const [adAccountId, setAdAccountId] = useState<string>(ALL);
  const deferredSearch = useDeferredValue(search.trim());

  const accounts = useWorkspaceAdAccounts(workspace.id);
  const campaigns = useCampaigns(workspace.id, {
    platform: platform === ALL ? undefined : platform,
    status: status === ALL ? undefined : status,
    adAccountId: adAccountId === ALL ? undefined : adAccountId,
    search: deferredSearch || undefined,
  });

  const shownAccounts = useMemo(
    () => (accounts.data ?? []).filter((a) => isPlatformShown(a.platform)),
    [accounts.data],
  );
  const platforms = useMemo(
    () => [...new Set(shownAccounts.map((a) => a.platform))],
    [shownAccounts],
  );
  const filtered = search !== "" || platform !== ALL || status !== ALL || adAccountId !== ALL;
  const data = campaigns.data;
  // The API leaves out hidden platforms; filter the rows here as well, but keep its totals as sent.
  const rows = useMemo(() => (data?.campaigns ?? []).filter((c) => isPlatformShown(c.platform)), [data]);

  if (accounts.data && shownAccounts.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader title="Campaigns" description="Every campaign from every connected platform." />
        <Card>
          <EmptyState
            icon={Plug}
            title="No ad accounts connected"
            description="Connect Meta or Google Ads to see and manage your campaigns here."
            action={
              <Button asChild>
                <Link href={`/w/${workspace.id}/integrations`}>Connect a platform</Link>
              </Button>
            }
          />
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Campaigns"
        description="Every campaign from every connected platform, in one table."
        actions={
          <>
            <DateRangePicker />
            {can("campaigns:edit") && (
              <>
                <Button asChild variant="secondary">
                  <Link href={`/w/${workspace.id}/agent`}>
                    <WandSparkles /> Build with AI
                  </Link>
                </Button>
                <Button asChild>
                  <Link href={`/w/${workspace.id}/campaigns/new`}>
                    <Plus /> Create campaign
                  </Link>
                </Button>
              </>
            )}
          </>
        }
      />

      <DraftsList workspaceId={workspace.id} canEdit={can("campaigns:edit")} />

      {data && (
        <div className="stagger grid grid-cols-2 gap-3.5 sm:grid-cols-4">
          {[
            { label: "Spend", value: data.totals.spend, format: (v: number) => moneyCompact(v, data.currency), full: money(data.totals.spend, data.currency) },
            { label: "Conversions", value: data.totals.conversions, format: (v: number) => number(v, { currency: data.currency }), full: number(data.totals.conversions, { decimals: 1, currency: data.currency }) },
            { label: "Cost / conv.", value: data.totals.cpa, format: (v: number) => money(v, data.currency, { decimals: 0 }), full: money(data.totals.cpa, data.currency) },
            { label: "ROAS", value: data.totals.roas, format: (v: number) => multiple(v), full: multiple(data.totals.roas) },
          ].map((s) => (
            <div key={s.label} className="surface-card min-w-0 px-4 py-3.5" title={s.full}>
              <div className="text-[0.8125rem] font-semibold text-muted-foreground">{s.label}</div>
              <div className="mt-0.5 truncate text-[1.375rem] leading-tight font-extrabold tracking-[-0.02em] tabular">
                {s.value == null ? "—" : <AnimatedNumber value={s.value} format={s.format} />}
              </div>
            </div>
          ))}
        </div>
      )}
      {data && <FxNote fx={data.fx} className="-mt-2" />}

      <div className="flex flex-wrap items-center gap-2.5 animate-rise" style={{ "--i": 2 } as React.CSSProperties}>
        <div className="relative min-w-0 flex-[1_1_100%] sm:max-w-[360px] sm:flex-[1_1_240px]">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            placeholder="Search campaigns…"
            aria-label="Search campaigns"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Select value={platform} onValueChange={(v) => setPlatform(v as Platform | typeof ALL)}>
          <SelectTrigger className="min-w-0 flex-[1_1_calc(50%-5px)] sm:w-[180px] sm:flex-none">
            <SelectValue placeholder="Platform" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All platforms</SelectItem>
            {platforms.map((p) => (
              <SelectItem key={p} value={p}>
                <PlatformIcon platform={p} size="xs" />
                {PLATFORM_INFO[p].name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={(v) => setStatus(v as EntityStatus | typeof ALL)}>
          <SelectTrigger className="min-w-0 flex-[1_1_calc(50%-5px)] sm:w-[150px] sm:flex-none">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All statuses</SelectItem>
            <SelectItem value="ACTIVE">Active</SelectItem>
            <SelectItem value="PAUSED">Paused</SelectItem>
            <SelectItem value="ARCHIVED">Archived</SelectItem>
          </SelectContent>
        </Select>
        {shownAccounts.length > 1 && (
          <Select value={adAccountId} onValueChange={setAdAccountId}>
            <SelectTrigger className="min-w-0 flex-[1_1_calc(50%-5px)] sm:w-[210px] sm:flex-none">
              <SelectValue placeholder="Ad account" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All ad accounts</SelectItem>
              {shownAccounts.map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  <PlatformIcon platform={a.platform} size="xs" />
                  <span className="truncate">{a.name}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {filtered && (
          <Button
            variant="ghost"
            className="text-muted-foreground animate-rise"
            onClick={() => {
              setSearch("");
              setPlatform(ALL);
              setStatus(ALL);
              setAdAccountId(ALL);
            }}
          >
            <X /> Reset
          </Button>
        )}
      </div>

      <Card className="gap-0 overflow-hidden py-0 animate-rise" style={{ "--i": 3 } as React.CSSProperties}>
        {campaigns.isError ? (
          <ErrorState message={campaigns.error.message} onRetry={() => campaigns.refetch()} />
        ) : !data ? (
          <LoadingState variant="table" rows={8} label="Loading campaigns" />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={Megaphone}
            title={filtered ? "No campaigns match these filters" : "No campaigns yet"}
            description={
              filtered
                ? "Try a different search or clear the filters."
                : "Campaigns appear here after your ad accounts finish syncing."
            }
            action={
              filtered && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setSearch("");
                    setPlatform(ALL);
                    setStatus(ALL);
                    setAdAccountId(ALL);
                  }}
                >
                  Clear filters
                </Button>
              )
            }
          />
        ) : (
          <div className={cn("transition-opacity duration-300", campaigns.isPlaceholderData && "opacity-60")}>
            <CampaignsTable
              campaigns={rows}
              totals={data.totals}
              currency={data.currency}
              workspaceId={workspace.id}
              canEdit={can("campaigns:edit")}
            />
          </div>
        )}
      </Card>
    </div>
  );
}
