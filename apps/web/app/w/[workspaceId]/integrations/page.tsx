"use client";

import { CONNECT_CREDENTIALS, PLATFORM_INFO, credentialGroupFor, isPlatformShown, type AdAccountDTO, type ConnectionDTO, type Platform } from "@ashniva/shared";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CreditCard,
  FlaskConical,
  KeyRound,
  Loader2,
  MoreHorizontal,
  Plug,
  RefreshCw,
  Trash2,
  Unplug,
  XCircle,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, ErrorState, LoadingState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { PlatformIcon } from "@/components/platform-icon";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SectionCard } from "@/components/ui/section-card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { LEAD_SYNC_PLATFORMS } from "@/lib/lead-sync";
import { ApiError, api } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { toastError } from "@/lib/forms";
import { friendlySyncError } from "@/lib/sync-errors";
import { LeadSourcesSection } from "@/components/integrations/lead-sources";
import { DataExportsSection } from "@/components/integrations/data-exports";
import { CrmSyncSection } from "@/components/integrations/crm-sync";
import { qk, useAdAccounts, useConnections, usePlatforms, type PlatformCatalogItem } from "@/lib/queries";
import { cn } from "@/lib/utils";

const UNASSIGNED = "__none__";

export default function IntegrationsPage() {
  return (
    <div className="space-y-7">
      <PageHeader
        title="Integrations"
        description="Connect your ad platforms and choose which ad accounts report into each workspace."
      />
      <Suspense>
        <OAuthResultNotice />
      </Suspense>
      <HowConnectingWorks />
      <PlatformsSection />
      <ConnectionsSection />
      <AdAccountsSection />
      <LeadSourcesSection />
      <CrmSyncSection />
      <DataExportsSection />
    </div>
  );
}

/** Reads ?connected= / ?error= set by the OAuth callback and shows a toast once. */
function OAuthResultNotice() {
  const params = useSearchParams();
  const router = useRouter();
  const { workspace } = useWorkspace();

  useEffect(() => {
    const connected = params.get("connected");
    const error = params.get("error");
    if (!connected && !error) return;
    if (connected && connected in PLATFORM_INFO) {
      const n = Number(params.get("accounts") ?? 0);
      const name = PLATFORM_INFO[connected as Platform].name;
      if (n === 0) toast.warning(`${name} signed in, but that login has no ad account`, { description: "Create one on the platform and choose Sync now, or connect a different login." });
      else if (params.get("added") === "0") toast.warning(`${name} signed in, but no ad account was added to this workspace`, { description: `${n} ad ${n === 1 ? "account was" : "accounts were"} found. They are already used in another workspace, or your plan's ad account limit is full.` });
      else toast.success(`${name} connected`, { description: `${n} ad ${n === 1 ? "account" : "accounts"} found. Your data is syncing now.` });
    }
    if (error) toast.error("Connection failed", { description: error });
    router.replace(`/w/${workspace.id}/integrations`);
  }, [params, router, workspace.id]);

  return null;
}

function HowConnectingWorks() {
  const steps = [
    ["Click Connect", "Pick a platform below. Most are a normal sign-in; Outbrain, The Trade Desk, Criteo, Apple Ads and Taboola ask for your own API keys."],
    ["Sign in and allow access", "Use the login that can see your ad accounts (e.g. your Business Manager or MCC admin)."],
    ["Choose a workspace", "Ad accounts found are added to the workspace you connected from. Move one below if it belongs elsewhere."],
  ];
  return (
    <div className="surface-card grid divide-y animate-rise md:grid-cols-3 md:divide-x md:divide-y-0">
      {steps.map(([title, body], i) => (
        <div key={title} className="flex gap-3 p-[18px]">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-[0.8125rem] font-extrabold text-primary-ink">{i + 1}</span>
          <div>
            <div className="text-sm font-bold">{title}</div>
            <p className="mt-0.5 text-[0.8125rem] leading-relaxed text-muted-foreground">{body}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

// ───────────────────────── Platforms ─────────────────────────

function availabilityRank(p: { supported: boolean; configured: boolean }, connected: number) {
  if (connected > 0) return 0;
  if (p.supported && p.configured) return 1;
  if (p.supported) return 2;
  return 3;
}

function PlatformsSection() {
  const { org, workspace, can, me } = useWorkspace();
  const platforms = usePlatforms(org.id);
  const connections = useConnections(org.id);
  const accounts = useAdAccounts(org.id);
  const [connecting, setConnecting] = useState<Platform | null>(null);
  const [keysFor, setKeysFor] = useState<PlatformCatalogItem | null>(null);
  const [shopOpen, setShopOpen] = useState(false);
  const [shop, setShop] = useState("");
  const [shopError, setShopError] = useState<string | null>(null);
  const isOwner = me.user.isSuperAdmin;

  /** Starts the OAuth sign-in; returns the error message when it can't. */
  async function connect(p: Platform, extra?: { shop?: string }): Promise<string | null> {
    setConnecting(p);
    try {
      const { url } = await api<{ url: string }>(`/orgs/${org.id}/connections/${p.toLowerCase()}/authorize`, {
        method: "POST",
        body: { workspaceId: workspace.id, ...extra },
      });
      window.location.assign(url);
      return null;
    } catch (err) {
      toastError(err);
      setConnecting(null);
      return err instanceof Error ? err.message : "Couldn't start the connection.";
    }
  }

  function startConnect(p: PlatformCatalogItem) {
    if (p.connectsWithCredentials) {
      setKeysFor(p);
      return;
    }
    if (p.id === "SHOPIFY") {
      setShop("");
      setShopError(null);
      setShopOpen(true);
      return;
    }
    void connect(p.id);
  }

  async function connectShop(e: React.FormEvent) {
    e.preventDefault();
    const domain = shopifyDomain(shop);
    if (!domain) {
      setShopError("Enter the store domain, like your-store.myshopify.com.");
      return;
    }
    setShopError(null);
    const error = await connect("SHOPIFY", { shop: domain });
    if (error) setShopError(error);
  }

  const live = (p: Platform) => connections.data?.filter((c) => c.platform === p && c.mode === "LIVE" && c.status !== "REVOKED") ?? [];
  /** Logins that feed this workspace: a card says "Connected" only for those. */
  const hereCount = (p: Platform) =>
    live(p).filter((c) => accounts.data?.some((a) => a.connectionId === c.id && a.workspaceId === workspace.id)).length;
  /** Signed in, but the platform returned no ad account: it belongs to no workspace yet, and is not "used elsewhere". */
  const hasEmptyLogin = (p: Platform) => accounts.data !== undefined && live(p).some((c) => !accounts.data.some((a) => a.connectionId === c.id));

  return (
    <section className="space-y-3.5">
      <SectionTitle
        title="Ad platforms"
        description={`Connect the logins that ${workspace.name} advertises from. Your team never has to share passwords.`}
      />
      <p className="text-sm text-muted-foreground animate-rise">
        After a platform is connected, open{" "}
        <Link href={`/w/${workspace.id}/formats`} className="rounded-sm font-semibold text-primary-ink underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/45 focus-visible:outline-none">
          Ad formats
        </Link>{" "}
        to see each platform&apos;s ad types and start a campaign with its own form.
      </p>
      {platforms.isError ? (
        <Card><ErrorState message={platforms.error.message} onRetry={() => platforms.refetch()} /></Card>
      ) : !platforms.data ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))] gap-3.5" role="status" aria-busy="true" aria-label="Loading platforms">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[232px] rounded-xl" />)}
        </div>
      ) : (
        <div className="stagger grid auto-rows-fr grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))] gap-3.5">
          {/* Connected first, then what can be connected, then "Not available yet", then the roadmap. */}
          {[...platforms.data].sort((a, b) => availabilityRank(a, hereCount(a.id)) - availabilityRank(b, hereCount(b.id))).map((p) => (
            <PlatformCard
              key={p.id}
              platform={p}
              connected={hereCount(p.id)}
              noAccounts={hereCount(p.id) === 0 && hasEmptyLogin(p.id)}
              elsewhere={accounts.data !== undefined && hereCount(p.id) === 0 && !hasEmptyLogin(p.id) && live(p.id).length > 0}
              isOperator={isOwner}
              canManage={can("integrations:manage")}
              billingHref={org.locked ? `/w/${workspace.id}/settings/billing` : undefined}
              loading={connecting === p.id}
              onConnect={() => startConnect(p)}
            />
          ))}
        </div>
      )}
      <ConnectWithKeysDialog
        key={keysFor?.id ?? "closed"}
        platform={keysFor?.id ?? null}
        onClose={() => setKeysFor(null)}
        onUseOperatorKeys={
          isOwner && keysFor?.operatorKeys
            ? () => {
                const p = keysFor.id;
                setKeysFor(null);
                void connect(p);
              }
            : undefined
        }
      />
      <Dialog open={shopOpen} onOpenChange={setShopOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Connect Shopify</DialogTitle>
            <DialogDescription>Enter the store you want to record campaigns for. You will then approve the app on Shopify.</DialogDescription>
          </DialogHeader>
          <form onSubmit={connectShop} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="shopify-shop">Store domain</Label>
              <Input
                id="shopify-shop"
                value={shop}
                placeholder="your-store.myshopify.com"
                onChange={(e) => {
                  setShop(e.target.value);
                  setShopError(null);
                }}
                autoComplete="off"
                aria-invalid={Boolean(shopError)}
                aria-describedby={shopError ? "shopify-shop-error" : undefined}
              />
              {shopError && <p id="shopify-shop-error" className="text-sm text-destructive">{shopError}</p>}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setShopOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={!shop.trim() || connecting === "SHOPIFY"}>
                {connecting === "SHOPIFY" ? <Loader2 className="animate-spin" /> : <Plug />}
                Continue to Shopify
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}

/** Same rules as the API: "your-store", a URL, or your-store.myshopify.com; null when it isn't a store domain. */
function shopifyDomain(raw: string) {
  let shop = raw.trim().toLowerCase().replace(/^https?:\/\//, "").split("/")[0] ?? "";
  if (shop && !shop.includes(".")) shop = `${shop}.myshopify.com`;
  return /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop) ? shop : null;
}

function PlatformCard({
  platform: p,
  connected,
  noAccounts,
  elsewhere,
  isOperator,
  canManage,
  billingHref,
  loading,
  onConnect,
}: {
  platform: PlatformCatalogItem;
  connected: number;
  /** A sign-in went through, but the platform gave no ad account for it. */
  noAccounts: boolean;
  /** A login exists in the organization, but none of its accounts are in this workspace. */
  elsewhere: boolean;
  /** The platform owner: told where the API keys are set. */
  isOperator: boolean;
  canManage: boolean;
  /** Set when the organization is locked: connecting needs a plan first. */
  billingHref?: string;
  loading: boolean;
  onConnect: () => void;
}) {
  const comingSoon = !p.supported;
  return (
    <Card className={cn("gap-3 p-[18px]", comingSoon ? "bg-[color-mix(in_oklch,var(--sunken)_50%,var(--card))] shadow-soft-1" : "lift")}>
      <div className="flex items-start justify-between gap-3">
        <PlatformIcon platform={p.id} size="lg" className={cn(comingSoon && "opacity-60 grayscale-[35%]")} />
        {connected > 0 ? (
          <Badge variant="success" dot>Connected</Badge>
        ) : noAccounts ? (
          <Badge variant="warning" dot>No ad account</Badge>
        ) : comingSoon ? (
          <Badge variant="secondary">Coming soon</Badge>
        ) : null}
      </div>
      <div className="space-y-1">
        <h3 className="text-base font-bold">{p.name}</h3>
        <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">{p.description}</p>
      </div>
      <div className="flex flex-wrap gap-1">
        {p.channels.slice(0, 4).map((ch) => (
          <span key={ch} className="rounded-full bg-sunken px-2 py-0.5 text-[0.6875rem] font-medium text-muted-foreground">
            {ch}
          </span>
        ))}
      </div>
      <div className="mt-auto flex flex-col gap-2 pt-1">
        {noAccounts && !comingSoon && (
          <p className="text-xs leading-snug text-muted-foreground">
            Signed in, but that login has no ad account. Create one on {p.name} and choose Sync now under Connections, or connect a different login.
          </p>
        )}
        {(connected > 0 || noAccounts) && p.id !== "SHOPIFY" && !LEAD_SYNC_PLATFORMS.includes(p.id) && (
          <p className="text-xs leading-snug text-muted-foreground">Ads and reports only: leads from {p.name} aren&apos;t synced yet.</p>
        )}
        {elsewhere && !comingSoon && (
          <p className="text-xs leading-snug text-muted-foreground">
            Used by another workspace. Connect this company&apos;s own login, or move an account here under Ad accounts.
          </p>
        )}
        {comingSoon ? (
          <Button variant="outline" size="sm" className="w-full" disabled>
            On the roadmap
          </Button>
        ) : !p.configured ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="block">
                <Button variant="outline" size="sm" className="w-full" disabled>
                  Not available yet
                </Button>
              </span>
            </TooltipTrigger>
            <TooltipContent className="max-w-64">
              {isOperator
                ? `Add the ${p.name} API keys in Platform admin to switch this on.`
                : `Connecting ${p.name} isn't switched on yet. Ask your Ashniva administrator, or load sample data below to try the product.`}
            </TooltipContent>
          </Tooltip>
        ) : billingHref ? (
          <>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="block">
                  <Button size="sm" variant="outline" className="w-full" disabled>
                    <Plug /> Connect
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent className="max-w-64">Your organization is read-only until a plan is active. Choose a plan to connect platforms.</TooltipContent>
            </Tooltip>
            <Button asChild size="sm" variant="ghost" className="w-full">
              <Link href={billingHref}><CreditCard /> Choose a plan</Link>
            </Button>
          </>
        ) : (
          <Button size="sm" variant={connected || noAccounts ? "outline" : "default"} className="w-full" disabled={!canManage || loading} onClick={onConnect}>
            {loading ? <Loader2 className="animate-spin" /> : <Plug />}
            {connected || noAccounts ? "Connect another login" : "Connect"}
          </Button>
        )}
      </div>
    </Card>
  );
}

/**
 * Asks for the organization's own API keys on platforms without a sign-in. The
 * server checks them with a harmless read before saving, so a wrong key fails here.
 */
function ConnectWithKeysDialog({
  platform,
  onClose,
  onUseOperatorKeys,
}: {
  platform: Platform | null;
  onClose: () => void;
  /** Only for the platform operator, when the admin console has keys for this platform. */
  onUseOperatorKeys?: () => void;
}) {
  const { org, workspace } = useWorkspace();
  const queryClient = useQueryClient();
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);
  const spec = platform ? CONNECT_CREDENTIALS[platform] : undefined;
  const name = platform ? PLATFORM_INFO[platform].name : "";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!platform) return;
    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      const { accounts } = await api<{ accounts: number }>(`/orgs/${org.id}/connections/${platform.toLowerCase()}/credentials`, {
        method: "POST",
        body: { workspaceId: workspace.id, credentials: values },
      });
      toast.success(`${name} connected`, {
        description: `${accounts} ad ${accounts === 1 ? "account" : "accounts"} found. Your data is syncing now.`,
      });
      await Promise.all(
        ["platforms", "connections", "ad-accounts", "overview", "campaigns", "me", "workspace-ad-accounts"].map((k) =>
          queryClient.invalidateQueries({ queryKey: [k] }),
        ),
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't connect.");
      if (err instanceof ApiError && err.details) setFieldErrors(err.details);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={Boolean(spec)} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Connect {name}</DialogTitle>
          <DialogDescription>
            {spec?.help}{" "}
            {spec && (
              <a href={spec.docsUrl} target="_blank" rel="noreferrer" className="font-semibold text-primary-ink underline-offset-4 hover:underline">
                Where to find them
              </a>
            )}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {spec?.fields.map((f) => {
            const id = `connect-${f.key}`;
            const problem = fieldErrors[f.key]?.[0];
            const common = {
              id,
              value: values[f.key] ?? "",
              placeholder: f.placeholder,
              autoComplete: "off",
              spellCheck: false,
              "aria-invalid": Boolean(problem),
              "aria-describedby": problem || f.help ? `${id}-note` : undefined,
            };
            const set = (v: string) => setValues((prev) => ({ ...prev, [f.key]: v }));
            return (
              <div key={f.key} className="space-y-2">
                <Label htmlFor={id}>{f.label}</Label>
                {f.multiline ? (
                  <Textarea {...common} rows={5} className="max-h-48 font-mono text-xs" onChange={(e) => set(e.target.value)} />
                ) : (
                  <Input {...common} type={f.secret ? "password" : "text"} onChange={(e) => set(e.target.value)} />
                )}
                {(problem || f.help) && (
                  <p id={`${id}-note`} className={cn("text-xs", problem ? "text-destructive" : "text-muted-foreground")}>
                    {problem ?? f.help}
                  </p>
                )}
              </div>
            );
          })}
          <p className="text-xs text-muted-foreground">
            Keys are stored encrypted and used only for your organization, so this connection sees only the accounts they can reach.
          </p>
          {error && (
            <p role="alert" className="rounded-xl border border-destructive/20 bg-destructive-soft px-3 py-2.5 text-sm text-destructive animate-rise">
              {error}
            </p>
          )}
          <DialogFooter className="gap-2 sm:justify-between">
            {onUseOperatorKeys ? (
              <Button type="button" variant="ghost" disabled={busy} onClick={onUseOperatorKeys}>
                <KeyRound /> Use the admin console keys
              </Button>
            ) : (
              <span />
            )}
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : <Plug />}
                {busy ? "Checking keys…" : "Check and connect"}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ───────────────────────── Connections ─────────────────────────

function ConnectionsSection() {
  const { org, workspace, can } = useWorkspace();
  const queryClient = useQueryClient();
  const connections = useConnections(org.id);
  const platforms = usePlatforms(org.id);
  const accounts = useAdAccounts(org.id);
  const [showOthers, setShowOthers] = useState(false);
  const [removing, setRemoving] = useState<ConnectionDTO | null>(null);
  const [busy, setBusy] = useState(false);
  const canManage = can("integrations:manage");
  const hasSample = connections.data?.some((c) => c.mode === "DEMO");

  const refresh = () =>
    Promise.all(
      ["connections", "ad-accounts", "overview", "campaigns", "me", "workspace-ad-accounts"].map((k) =>
        queryClient.invalidateQueries({ queryKey: [k] }),
      ),
    );

  async function sync(c: ConnectionDTO) {
    try {
      await api(`/orgs/${org.id}/connections/${c.id}/sync`, { method: "POST" });
      queryClient.setQueryData<ConnectionDTO[]>(qk.connections(org.id), (list) =>
        list?.map((x) => (x.id === c.id ? { ...x, syncStatus: "QUEUED" } : x)),
      );
      toast.success("Sync started", { description: "Fresh data will appear in a minute." });
      void queryClient.invalidateQueries({ queryKey: qk.connections(org.id) });
    } catch (err) {
      toastError(err);
    }
  }

  /** Signs in again for a login whose access lapsed. Platforms that use the customer's own keys re-enter them on the platform card. */
  async function reconnect(c: ConnectionDTO) {
    const item = platforms.data?.find((p) => p.id === c.platform);
    if (item?.connectsWithCredentials || c.platform === "SHOPIFY") {
      toast.info(`Enter the ${PLATFORM_INFO[c.platform].name} keys again`, { description: "Use the platform's card above to connect with fresh keys." });
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    try {
      const { url } = await api<{ url: string }>(`/orgs/${org.id}/connections/${c.platform.toLowerCase()}/authorize`, { method: "POST", body: { workspaceId: workspace.id } });
      window.location.assign(url);
    } catch (err) {
      toastError(err);
    }
  }

  async function remove() {
    if (!removing) return;
    setBusy(true);
    try {
      await api(`/orgs/${org.id}/connections/${removing.id}`, { method: "DELETE" });
      toast.success(`${PLATFORM_INFO[removing.platform].name} disconnected`);
      setRemoving(null);
      await refresh();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  async function sampleData(action: "add" | "remove") {
    setBusy(true);
    try {
      if (action === "add") {
        await api(`/orgs/${org.id}/sample-data`, { method: "POST", body: { workspaceId: workspace.id } });
        toast.success("Sample data is loading");
      } else {
        await api(`/orgs/${org.id}/sample-data`, { method: "DELETE" });
        toast.success("Sample data removed");
      }
      await refresh();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  const allConnections = accounts.data && connections.data?.filter((c) => isPlatformShown(c.platform));
  /** A login belongs to another workspace when its accounts are all assigned, and none of them here. */
  const isElsewhere = (c: ConnectionDTO) => {
    const own = accounts.data?.filter((a) => a.connectionId === c.id) ?? [];
    return own.some((a) => a.workspaceId) && !own.some((a) => a.workspaceId === workspace.id || !a.workspaceId);
  };
  const otherCount = allConnections?.filter(isElsewhere).length ?? 0;
  const shownConnections = showOthers ? allConnections : allConnections?.filter((c) => !isElsewhere(c));

  return (
    <section>
      <SectionCard
        rise
        flush
        title="Connections"
        description={`Logins that feed ${workspace.name}, and their sync health.`}
        action={
          canManage && connections.data && (
            <Button variant="outline" size="sm" disabled={busy} onClick={() => sampleData(hasSample ? "remove" : "add")}>
              <FlaskConical />
              {hasSample ? "Remove sample data" : "Load sample data"}
            </Button>
          )
        }
      >
        {connections.isError ? (
          <ErrorState message={connections.error.message} onRetry={() => connections.refetch()} />
        ) : !shownConnections ? (
          <LoadingState variant="table" rows={3} label="Loading connections" />
        ) : shownConnections.length === 0 ? (
          <EmptyState icon={Unplug} title="No connections yet" description={`Connect a platform above to start syncing ${workspace.name}'s campaigns and performance data.`} />
        ) : (
          <ul className="stagger divide-y border-t">
            {shownConnections.map((c) => (
              <li key={c.id} className="flex flex-col gap-3 px-5 py-3.5 transition-colors duration-150 hover:bg-[color-mix(in_oklch,var(--primary-soft)_35%,var(--card))] sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <PlatformIcon platform={c.platform} size="md" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-semibold">{PLATFORM_INFO[c.platform].name}</span>
                      {c.mode === "DEMO" && <Badge variant="violet" className="h-5 text-[0.6875rem]">Sample data</Badge>}
                    </div>
                    <div className="truncate text-[0.8125rem] text-muted-foreground">
                      {c.mode === "DEMO" ? "Simulated account for exploring the product" : c.externalUserName ?? "Connected login"}
                      {c.connectedBy && c.mode === "LIVE" && <> · added by {c.connectedBy}</>}
                      {" · "}
                      {c.adAccountCount} {c.adAccountCount === 1 ? "account" : "accounts"}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-3 sm:justify-end">
                  <SyncBadge connection={c} onReconnect={canManage ? () => void reconnect(c) : undefined} />
                  {canManage && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label="Connection actions">
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          disabled={c.syncStatus === "RUNNING"}
                          onSelect={() => sync(c)}
                        >
                          <RefreshCw /> Sync now
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" onSelect={() => setRemoving(c)}>
                          <Trash2 /> Disconnect
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {otherCount > 0 && <OtherWorkspacesToggle shown={showOthers} count={otherCount} noun="login" onToggle={() => setShowOthers((v) => !v)} />}
      </SectionCard>

      <AlertDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect {removing && PLATFORM_INFO[removing.platform].name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Its {removing?.adAccountCount} ad {removing?.adAccountCount === 1 ? "account" : "accounts"} and all synced
              campaigns and history will be removed from every workspace. Your campaigns on the platform itself are not
              affected.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={busy}
              onClick={(e) => {
                e.preventDefault();
                void remove();
              }}
            >
              {busy && <Loader2 className="animate-spin" />}
              Disconnect
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function SyncBadge({ connection: c, onReconnect }: { connection: ConnectionDTO; onReconnect?: () => void }) {
  if (c.status === "EXPIRED" || c.syncStatus === "FAILED") {
    const why = friendlySyncError(c.lastSyncError, c.status);
    const expired = c.status === "EXPIRED";
    return (
      <div className="flex items-center gap-2.5">
        <div className="max-w-64 text-right">
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge variant="destructive" tabIndex={0} className="cursor-help">
                {expired ? <XCircle /> : <AlertTriangle />}
                {expired ? "Access expired" : "Sync failed"}
              </Badge>
            </TooltipTrigger>
            <TooltipContent className="max-w-72">{c.lastSyncError ?? "Unknown error"}</TooltipContent>
          </Tooltip>
          <p className="mt-1 text-xs leading-snug text-muted-foreground">{why.message}</p>
        </div>
        {why.reconnect && onReconnect && (
          <Button size="sm" variant="outline" onClick={onReconnect}>
            <Plug /> Reconnect
          </Button>
        )}
      </div>
    );
  }
  if (c.syncStatus === "QUEUED" || c.syncStatus === "RUNNING") {
    return (
      <Badge variant="info">
        <Loader2 className="animate-spin" /> {c.syncStatus === "QUEUED" ? "Queued" : "Syncing…"}
      </Badge>
    );
  }
  return (
    <Badge variant={c.lastSyncedAt ? "success" : "secondary"} dot>
      {c.lastSyncedAt ? `Synced ${timeAgo(c.lastSyncedAt)}` : "Waiting for first sync"}
    </Badge>
  );
}

// ───────────────────────── Ad accounts ─────────────────────────

function AdAccountsSection() {
  const { org, workspace, can } = useWorkspace();
  const [showOthers, setShowOthers] = useState(false);
  const queryClient = useQueryClient();
  const accounts = useAdAccounts(org.id);
  const canManage = can("integrations:manage");

  async function assign(accountId: string, workspaceId: string | null) {
    try {
      await api(`/orgs/${org.id}/ad-accounts/${accountId}`, { method: "PATCH", body: { workspaceId } });
      toast.success(workspaceId ? "Ad account assigned" : "Ad account unassigned");
      await Promise.all(
        ["ad-accounts", "overview", "campaigns", "me", "workspace-ad-accounts", "connections"].map((k) =>
          queryClient.invalidateQueries({ queryKey: [k] }),
        ),
      );
    } catch (err) {
      toastError(err);
    }
  }

  const allAccounts = accounts.data?.filter((a) => isPlatformShown(a.platform));
  if (allAccounts && allAccounts.length === 0) return null;
  const isElsewhere = (a: AdAccountDTO) => a.workspaceId !== null && a.workspaceId !== workspace.id;
  const otherCount = allAccounts?.filter(isElsewhere).length ?? 0;
  const shownAccounts = showOthers ? allAccounts : allAccounts?.filter((a) => !isElsewhere(a));

  return (
    <section>
      <SectionCard
        rise
        flush
        title="Ad accounts"
        description={`${workspace.name}'s ad accounts, and ones not assigned yet. Only assigned accounts are synced and counted in reports.`}
      >
        {!shownAccounts ? (
          <LoadingState variant="table" rows={3} label="Loading ad accounts" />
        ) : shownAccounts.length === 0 ? (
          <EmptyState icon={Unplug} title="No ad accounts here" description={`Connect a platform above, or move an account into ${workspace.name}.`} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-5">Account</TableHead>
                <TableHead className="hidden md:table-cell">Account ID</TableHead>
                <TableHead className="hidden sm:table-cell">Currency</TableHead>
                <TableHead className="hidden lg:table-cell">Last synced</TableHead>
                <TableHead className="pr-5 text-right">Workspace</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shownAccounts.map((a) => (
                <TableRow key={a.id}>
                  <TableCell className="pl-5">
                    <div className="flex items-center gap-2.5">
                      <PlatformIcon platform={a.platform} size="sm" />
                      <span className="font-semibold">{a.name}</span>
                    </div>
                  </TableCell>
                  <TableCell className="hidden font-mono text-xs text-muted-foreground md:table-cell">{a.externalId}</TableCell>
                  <TableCell className="hidden sm:table-cell">{a.currency}</TableCell>
                  <TableCell className="hidden text-muted-foreground lg:table-cell">
                    {a.lastSyncedAt ? timeAgo(a.lastSyncedAt) : "—"}
                  </TableCell>
                  <TableCell className="pr-5 text-right">
                    {canManage ? (
                      <Select
                        value={a.workspaceId ?? UNASSIGNED}
                        onValueChange={(v) => assign(a.id, v === UNASSIGNED ? null : v)}
                      >
                        <SelectTrigger size="sm" className="ml-auto w-[190px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent align="end">
                          <SelectItem value={UNASSIGNED}>
                            <span className="text-muted-foreground">Not assigned</span>
                          </SelectItem>
                          {org.workspaces.map((w) => (
                            <SelectItem key={w.id} value={w.id}>
                              {w.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <span className="text-sm">{a.workspaceName ?? "Not assigned"}</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {otherCount > 0 && <OtherWorkspacesToggle shown={showOthers} count={otherCount} noun="account" onToggle={() => setShowOthers((v) => !v)} />}
      </SectionCard>
    </section>
  );
}

/** Lists show this workspace only; this opens the rest, so an account can still be moved. */
function OtherWorkspacesToggle({ shown, count, noun, onToggle }: { shown: boolean; count: number; noun: string; onToggle: () => void }) {
  return (
    <div className="border-t px-5 py-2.5">
      <Button variant="ghost" size="sm" aria-expanded={shown} onClick={onToggle}>
        {shown ? "Hide other workspaces" : `Show ${count} ${count === 1 ? noun : `${noun}s`} in other workspaces`}
      </Button>
    </div>
  );
}

function SectionTitle({ title, description }: { title: string; description: string }) {
  return (
    <div className="min-w-0 flex-1 space-y-1 animate-rise">
      <h2 className="text-xl font-extrabold tracking-[-0.02em]">{title}</h2>
      <p className="text-sm text-muted-foreground">{description}</p>
    </div>
  );
}
