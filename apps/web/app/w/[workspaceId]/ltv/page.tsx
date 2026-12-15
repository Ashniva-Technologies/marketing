"use client";

import {
  ATTRIBUTED_BY_LABELS,
  COHORT_MONTHS,
  PLATFORM_INFO,
  type AttributedBy,
  type LtvCohortRow,
  type LtvReportDTO,
  type LtvRow,
  type ShopifyStoreDTO,
} from "@ashniva/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, RefreshCw, ShoppingBag, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { DateRangePicker } from "@/components/app/date-range-picker";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, ErrorState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { PlatformIcon } from "@/components/platform-icon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { Segmented, segmentedItemClass } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { api, errorMessage } from "@/lib/api";
import { useDateRange } from "@/lib/date-range";
import { money, multiple, timeAgo } from "@/lib/format";
import { useCampaigns } from "@/lib/queries";
import { cn } from "@/lib/utils";

const dash = "—";
const pct = (v: number | null) => (v == null ? dash : `${Math.round(v * 100)}%`);
const roas = (v: number | null) => (v == null ? dash : multiple(v));
const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

function useLtv(workspaceId: string) {
  const { from, to, ready } = useDateRange();
  return useQuery({
    queryKey: ["shopify-ltv", workspaceId, from, to],
    queryFn: () => api<LtvReportDTO>(`/workspaces/${workspaceId}/shopify/ltv`, { query: { from, to } }),
    enabled: ready,
    placeholderData: keepPreviousData,
  });
}

/** Shopify orders → LTV and true ROAS. */
export default function LtvPage() {
  const { workspace, can } = useWorkspace();
  const report = useLtv(workspace.id);
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["shopify-ltv", workspace.id] });
  const sample = useMutation({
    mutationFn: () => api(`/workspaces/${workspace.id}/shopify/sample-store`, { method: "POST" }),
    onSuccess: () => {
      toast.success("Sample store added with its orders.");
      void refresh();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const header = (
    <PageHeader
      title="LTV & true ROAS"
      description="What customers from each campaign are worth after their first order: Shopify revenue at 30, 90 and 180 days against ad spend."
      actions={<DateRangePicker />}
    />
  );

  if (report.isError) return <div className="space-y-6">{header}<ErrorState message="Couldn't load the LTV report." onRetry={() => report.refetch()} /></div>;
  const data = report.data;
  if (!data) return <div className="space-y-6">{header}<Skeleton className="h-28 w-full" /><Skeleton className="h-72 w-full" /></div>;

  // Offline sales (store / POS imports) count as orders too, so the report shows without a Shopify store.
  if (data.stores.length === 0 && data.orders === 0) {
    return (
      <div className="space-y-6">
        {header}
        <EmptyState
          icon={ShoppingBag}
          title="Connect a Shopify store"
          description="Orders and refunds come in from Shopify and are credited to the campaign that brought each customer: ad tags, click ids, discount codes, or the same person on your tracked site."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button asChild><Link href={`/w/${workspace.id}/integrations`}>Connect Shopify</Link></Button>
              {can("integrations:manage") && (
                <Button variant="outline" onClick={() => sample.mutate()} disabled={sample.isPending}>
                  {sample.isPending ? <Loader2 className="animate-spin" /> : <Plus />} Try a sample store
                </Button>
              )}
            </div>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {header}
      {data.stores.length === 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-primary-soft/40 px-4 py-3" data-testid="ltv-no-store">
          <p className="min-w-0 text-sm">
            <span className="font-semibold">No Shopify store connected.</span>{" "}
            <span className="text-muted-foreground">These numbers come from your offline sales. Connect Shopify to include online orders and refunds.</span>
          </p>
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm"><Link href={`/w/${workspace.id}/integrations`}><ShoppingBag /> Connect Shopify</Link></Button>
            <Button asChild size="sm" variant="outline"><Link href={`/w/${workspace.id}/offline-sales`}>Offline sales</Link></Button>
          </div>
        </div>
      )}
      <Headline data={data} />
      <Breakdown data={data} />
      <Cohorts cohorts={data.cohorts} currency={data.currency} />
      {data.stores.length > 0 && <Stores stores={data.stores} onChanged={refresh} />}
    </div>
  );
}

function Figure({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="border-t-2 border-foreground pt-2.5">
      <div className="text-[0.6875rem] font-semibold tracking-[0.08em] text-muted-foreground uppercase">{label}</div>
      <div className="text-2xl font-bold tracking-tight tabular-nums">{value}</div>
      {note && <div className="text-xs text-muted-foreground">{note}</div>}
    </div>
  );
}

function Headline({ data }: { data: LtvReportDTO }) {
  const t = data.totals;
  const cur = data.currency;
  const growing = t.matured180 < 1 && t.newCustomers > 0;
  const attributed = Object.entries(data.attribution).filter(([k, n]) => k !== "none" && n > 0) as [AttributedBy, number][];
  return (
    <section className="space-y-4" data-testid="ltv-headline">
      <div className="grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-3 xl:grid-cols-6">
        <Figure label="New customers" value={t.newCustomers.toLocaleString("en-IN")} note={`${data.orders.toLocaleString("en-IN")} orders in range`} />
        <Figure label="Cost per customer" value={t.cac == null ? dash : money(t.cac, cur)} />
        <Figure label="First-order ROAS" value={roas(t.firstOrderRoas)} />
        <Figure label="30-day ROAS" value={roas(t.roas30)} />
        <Figure label="90-day ROAS" value={roas(t.roas90)} />
        <Figure label="180-day ROAS" value={roas(t.roas180)} note={growing ? `${pct(t.matured180)} of customers have had 180 days` : undefined} />
      </div>
      <p className="text-sm text-muted-foreground">
        Repeat purchase rate {pct(t.repeatRate)} · refunds {money(t.refunded, cur)} netted out
        {attributed.length > 0 && <> · credited by {attributed.map(([k, n]) => `${ATTRIBUTED_BY_LABELS[k].toLowerCase()} (${n})`).join(", ")}</>}
        {data.attribution.none > 0 && <> · {data.attribution.none} not tied to an ad</>}
      </p>
      {data.fxConversion === "unavailable" && <p className="text-xs text-muted-foreground">Some amounts are in another currency and no exchange rate was available, so they are shown unconverted.</p>}
    </section>
  );
}

type View = "campaign" | "platform" | "channel";

function Breakdown({ data }: { data: LtvReportDTO }) {
  const [view, setView] = useState<View>("campaign");
  const rows = view === "campaign" ? data.byCampaign : view === "platform" ? data.byPlatform : data.byChannel;
  const cur = data.currency;
  return (
    <SectionCard
      flush
      rise
      title="Return on ad spend over time"
      description="Customers acquired in the range, credited to the campaign of their first order. A ratio marked * is still growing: not every customer has had that long yet."
      action={
        <Segmented role="group" aria-label="Group by">
          {(["campaign", "platform", "channel"] as const).map((k) => (
            <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)} className={segmentedItemClass}>
              {k === "campaign" ? "Campaigns" : k === "platform" ? "Platforms" : "Channels"}
            </button>
          ))}
        </Segmented>
      }
    >
      {rows.length === 0 ? (
        <p className="px-5 pb-5 text-sm text-muted-foreground">No new customers or ad spend in this range.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="soft-table w-full text-sm" data-testid="ltv-table">
            <thead>
              <tr>
                <th className="pl-5!">{view === "campaign" ? "Campaign" : view === "platform" ? "Platform" : "Channel"}</th>
                <th className="text-right">Spend</th>
                <th className="text-right">New customers</th>
                <th className="text-right">Cost per customer</th>
                <th className="text-right">First order</th>
                <th className="text-right">30 days</th>
                <th className="text-right">90 days</th>
                <th className="text-right">180 days</th>
                <th className="pr-5! text-right">Repeat rate</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <Row key={r.key} r={r} cur={cur} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SectionCard>
  );
}

function Row({ r, cur }: { r: LtvRow; cur: string }) {
  const cell = (v: number | null, matured: number) => (
    <span title={matured < 1 && r.newCustomers > 0 ? `${pct(matured)} of these customers have had this long` : undefined}>
      {roas(v)}
      {v != null && matured < 1 && r.newCustomers > 0 && <span className="text-muted-foreground">*</span>}
    </span>
  );
  return (
    <tr>
      <td className="max-w-72 truncate pl-5! font-semibold">
        <span className="inline-flex items-center gap-2">
          {r.platform && <PlatformIcon platform={r.platform} className="size-4" />}
          {r.name}
        </span>
      </td>
      <td className="text-right tabular-nums">{money(r.spend, cur)}</td>
      <td className="text-right tabular-nums">{r.newCustomers}</td>
      <td className="text-right tabular-nums">{r.cac == null ? dash : money(r.cac, cur)}</td>
      <td className="text-right tabular-nums">{roas(r.firstOrderRoas)}</td>
      <td className="text-right tabular-nums">{cell(r.roas30, r.matured30)}</td>
      <td className="text-right tabular-nums">{cell(r.roas90, r.matured90)}</td>
      <td className="text-right font-semibold tabular-nums">{cell(r.roas180, r.matured180)}</td>
      <td className="pr-5! text-right tabular-nums">{pct(r.repeatRate)}</td>
    </tr>
  );
}

const channelName = (c: string) => (c in PLATFORM_INFO ? PLATFORM_INFO[c as keyof typeof PLATFORM_INFO].name : c.charAt(0).toUpperCase() + c.slice(1));

function Cohorts({ cohorts, currency }: { cohorts: LtvCohortRow[]; currency: string }) {
  if (!cohorts.length) return null;
  // Darker = more revenue per customer, relative to the best cell.
  const max = Math.max(1, ...cohorts.flatMap((c) => c.revenuePerCustomer.filter((v): v is number => v != null)));
  return (
    <SectionCard flush rise title="Cohorts" description="Customers grouped by the month of their first order and the channel that brought them: net revenue per customer, adding up month by month.">
      <div className="overflow-x-auto">
        <table className="soft-table w-full text-sm" data-testid="ltv-cohorts">
          <thead>
            <tr>
              <th className="pl-5!">First order</th>
              <th>Channel</th>
              <th className="text-right">Customers</th>
              {Array.from({ length: COHORT_MONTHS }, (_, i) => (
                <th key={i} className="text-right">{i === 0 ? "Month 0" : `+${i}`}</th>
              ))}
              <th className="pr-5! text-right">Repeat</th>
            </tr>
          </thead>
          <tbody>
            {cohorts.map((c) => (
              <tr key={`${c.month}|${c.channel}`}>
                <td className="pl-5! font-semibold whitespace-nowrap">{monthLabel(c.month)}</td>
                <td className="whitespace-nowrap">{channelName(c.channel)}</td>
                <td className="text-right tabular-nums">{c.customers}</td>
                {c.revenuePerCustomer.map((v, i) => (
                  <td key={i} className="text-right tabular-nums" style={v == null ? undefined : { backgroundColor: `color-mix(in oklab, var(--primary) ${Math.round((v / max) * 28)}%, transparent)` }}>
                    {v == null ? "" : money(v, currency)}
                  </td>
                ))}
                <td className="pr-5! text-right tabular-nums">{pct(c.repeatRate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SectionCard>
  );
}

function Stores({ stores, onChanged }: { stores: ShopifyStoreDTO[]; onChanged: () => void }) {
  return (
    <SectionCard rise title="Stores" description="Orders sync every 30 minutes, and right away through Shopify's order and refund webhooks.">
      <div className="divide-y">
        {stores.map((s) => (
          <StoreRow key={s.id} store={s} onChanged={onChanged} />
        ))}
      </div>
    </SectionCard>
  );
}

function StoreRow({ store, onChanged }: { store: ShopifyStoreDTO; onChanged: () => void }) {
  const { workspace, can } = useWorkspace();
  const manage = can("integrations:manage");
  const base = `/workspaces/${workspace.id}/shopify/stores/${store.id}`;
  const sync = useMutation({
    mutationFn: () => api<{ created: number; error?: string }>(`${base}/sync`, { method: "POST" }),
    onSuccess: (r) => {
      if (r.error) toast.error(r.error);
      else toast.success(r.created ? `${r.created} new orders.` : "Orders are up to date.");
      onChanged();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const save = useMutation({
    mutationFn: (body: { sendPurchases?: boolean; discountCampaigns?: Record<string, string> }) => api(base, { method: "PATCH", body }),
    onSuccess: () => {
      toast.success("Saved.");
      onChanged();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  return (
    <div className="space-y-4 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-semibold">{store.name} {store.mode === "DEMO" && <span className="text-xs font-normal text-muted-foreground">(sample)</span>}</div>
          <div className="text-xs text-muted-foreground">
            {store.shopDomain} · {store.ordersSynced.toLocaleString("en-IN")} orders · {store.lastSyncAt ? `synced ${timeAgo(store.lastSyncAt)}` : "not synced yet"}
            {store.mode === "LIVE" && (store.webhooksAt ? " · webhooks on" : store.webhookError ? " · webhooks off (scheduled sync only)" : "")}
          </div>
          {store.lastSyncError && <div className="text-xs text-destructive">{store.lastSyncError}</div>}
          {!store.hasOrderAccess && <div className="text-xs text-destructive">This store was connected before orders were read. Reconnect it in Integrations to allow reading orders and customers.</div>}
        </div>
        {manage && (
          <Button variant="outline" size="sm" onClick={() => sync.mutate()} disabled={sync.isPending}>
            {sync.isPending ? <Loader2 className="animate-spin" /> : <RefreshCw />} Sync now
          </Button>
        )}
      </div>
      <label className={cn("flex items-start gap-3", !manage && "opacity-70")}>
        <Switch checked={store.sendPurchases} disabled={!manage || save.isPending} onCheckedChange={(v) => save.mutate({ sendPurchases: v })} aria-label="Send purchases to Meta and Google" />
        <span className="text-sm">
          <span className="font-semibold">Send purchases to Meta and Google</span>
          <span className="block text-muted-foreground">Each paid order goes to your conversion destinations as a Purchase with its value. The order id is the event id, so a pixel that sends the same id is counted once. Refunds lower the value in Google.</span>
        </span>
      </label>
      <DiscountCodes store={store} disabled={!manage || save.isPending} onSave={(discountCampaigns) => save.mutate({ discountCampaigns })} />
    </div>
  );
}

function DiscountCodes({ store, disabled, onSave }: { store: ShopifyStoreDTO; disabled: boolean; onSave: (v: Record<string, string>) => void }) {
  const { workspace } = useWorkspace();
  const campaigns = useCampaigns(workspace.id, {});
  const [rows, setRows] = useState<{ code: string; campaignId: string }[]>(() => Object.entries(store.discountCampaigns).map(([code, campaignId]) => ({ code, campaignId })));
  const list = (campaigns.data?.campaigns ?? []).filter((c) => c.platform !== "SHOPIFY");
  const valid = rows.every((r) => r.code.trim() && r.campaignId);
  return (
    <div className="space-y-2">
      <div className="text-sm font-semibold">Discount codes</div>
      <p className="text-sm text-muted-foreground">Orders using a linked code are credited to its campaign when they carry no ad tags.</p>
      {rows.map((r, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2">
          <Input className="w-40 uppercase" placeholder="CODE" value={r.code} disabled={disabled} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, code: e.target.value } : x)))} aria-label="Discount code" />
          <select
            className="h-9 min-w-56 rounded-md border bg-background px-2 text-sm"
            value={r.campaignId}
            disabled={disabled}
            onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, campaignId: e.target.value } : x)))}
            aria-label="Campaign"
          >
            <option value="">Choose a campaign</option>
            {list.map((c) => (
              <option key={c.id} value={c.id}>{PLATFORM_INFO[c.platform].name} · {c.name}</option>
            ))}
          </select>
          <Button variant="ghost" size="icon" disabled={disabled} onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label="Remove code">
            <Trash2 />
          </Button>
        </div>
      ))}
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={disabled} onClick={() => setRows([...rows, { code: "", campaignId: "" }])}><Plus /> Add code</Button>
        <Button size="sm" disabled={disabled || !valid} onClick={() => onSave(Object.fromEntries(rows.map((r) => [r.code.trim().toUpperCase(), r.campaignId])))}>Save codes</Button>
      </div>
    </div>
  );
}
