"use client";

import {
  CREDENTIAL_GROUPS,
  PLANS,
  PLATFORM_INFO,
  isPlatformShown,
  type CredentialGroupId,
  type Platform,
} from "@ashniva/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Copy,
  Loader2,
  MoreHorizontal,
  Search,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useDeferredValue, useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { copyText } from "@/lib/clipboard";
import { CredentialsPanel, useCredentials } from "@/components/admin/credentials-panel";
import { PricingEditor } from "@/components/admin/pricing-editor";
import { Logo } from "@/components/brand";
import { PlatformIcon } from "@/components/platform-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormField } from "@/components/form-field";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ApiError, api } from "@/lib/api";
import { tokenCount, longDate, money, timeAgo } from "@/lib/format";
import { toastError } from "@/lib/forms";
import { useCatalog } from "@/lib/catalog";
import { useMe } from "@/lib/queries";

interface Stats {
  orgs: number;
  users: number;
  newOrgs30d: number;
  liveConnections: number;
  failingConnections: number;
  syncRuns24h: number;
  syncFailures24h: number;
  mrr: number;
  aiTokensUsedThisMonth: number;
  aiSalesThisMonth: number;
  byPlan: Record<string, number>;
}

const SUBSCRIPTION_BADGE: Record<string, { label: string; variant: "success" | "secondary" | "warning" | "destructive" }> = {
  TRIALING: { label: "Trialing", variant: "secondary" },
  ACTIVE: { label: "Active", variant: "success" },
  PAST_DUE: { label: "Past due", variant: "warning" },
  CANCELLED: { label: "Cancelled", variant: "destructive" },
  EXPIRED: { label: "Expired", variant: "destructive" },
};

interface AdminOrg {
  id: string;
  name: string;
  slug: string;
  plan: keyof typeof PLANS;
  subscriptionStatus: string;
  trialEndsAt: string | null;
  locked: boolean;
  aiTokenBalance: number;
  owner: { name: string; email: string } | null;
  counts: {
    members: number;
    workspaces: number;
    adAccounts: number;
    connections: number;
  };
  createdAt: string;
}

interface SyncFailure {
  id: string;
  platform: Platform;
  mode: string;
  login: string | null;
  org: { id: string; name: string };
  error: string | null;
  startedAt: string;
}

const TABS = ["overview", "keys", "pricing"] as const;
type Tab = (typeof TABS)[number];

export default function AdminPage() {
  return (
    <Suspense>
      <AdminConsole />
    </Suspense>
  );
}

function AdminConsole() {
  const params = useSearchParams();
  const initialTab = (TABS as readonly string[]).includes(
    params.get("tab") ?? "",
  )
    ? (params.get("tab") as Tab)
    : "overview";
  const initialGroup = CREDENTIAL_GROUPS.some(
    (g) => g.id === params.get("group"),
  )
    ? (params.get("group") as CredentialGroupId)
    : null;
  const [tab, setTab] = useState<Tab>(initialTab);
  useCatalog();
  const me = useMe();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [q, setQ] = useState("");
  const query = useDeferredValue(q);
  const allowed = me.data?.user.isSuperAdmin;

  useEffect(() => {
    if (me.data && !me.data.user.isSuperAdmin) router.replace("/app");
  }, [me.data, router]);

  const creds = useCredentials(!!allowed);
  const stats = useQuery({
    queryKey: ["admin-stats"],
    queryFn: () => api<Stats>("/admin/stats"),
    enabled: !!allowed,
  });
  const orgs = useQuery({
    queryKey: ["admin-orgs", query],
    queryFn: () => api<AdminOrg[]>("/admin/orgs", { query: { q: query } }),
    enabled: !!allowed,
  });
  const [granting, setGranting] = useState<AdminOrg | null>(null);
  const [creating, setCreating] = useState(false);
  const failures = useQuery({
    queryKey: ["admin-failures"],
    queryFn: () => api<SyncFailure[]>("/admin/sync-failures"),
    enabled: !!allowed,
  });

  async function update(
    org: AdminOrg,
    body: Record<string, unknown>,
    message: string,
    warn = false,
  ) {
    try {
      await api(`/admin/orgs/${org.id}`, { method: "PATCH", body });
      // Ending someone's access isn't good news: a warning, not a green success.
      (warn ? toast.warning : toast.success)(message, { description: org.name });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-orgs"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-stats"] }),
      ]);
    } catch (err) {
      toastError(err);
    }
  }

  if (
    me.isError ||
    (stats.error instanceof ApiError && stats.error.status === 403)
  ) {
    return (
      <div className="flex min-h-svh items-center justify-center bg-background px-5">
        <div className="surface-card flex max-w-sm flex-col items-center gap-3 p-8 text-center text-sm text-muted-foreground animate-rise">
          <span className="flex size-[52px] items-center justify-center rounded-2xl bg-neutral-soft text-muted-foreground shadow-soft-1">
            <ShieldCheck className="size-[22px]" aria-hidden />
          </span>
          You don&apos;t have access to the admin panel.
        </div>
      </div>
    );
  }

  const s = stats.data;
  const tiles = s
    ? [
        { label: "Monthly recurring revenue", value: money(s.mrr, "INR") },
        {
          label: "Organizations",
          value: `${s.orgs}`,
          sub: `+${s.newOrgs30d} in 30 days`,
        },
        { label: "Users", value: `${s.users}` },
        {
          label: "Live connections",
          value: `${s.liveConnections}`,
          sub: s.failingConnections
            ? `${s.failingConnections} need attention`
            : "All healthy",
        },
        {
          label: "Syncs (24h)",
          value: `${s.syncRuns24h}`,
          sub: `${s.syncFailures24h} failed`,
        },
        {
          label: "AI tokens used (this month)",
          value: tokenCount(s.aiTokensUsedThisMonth),
        },
        {
          label: "AI token sales (this month)",
          value: money(s.aiSalesThisMonth, "INR"),
        },
        {
          label: "Plans",
          value:
            Object.entries(s.byPlan)
              .map(
                ([p, n]) =>
                  `${PLANS[p as keyof typeof PLANS]?.name ?? p}: ${n}`,
              )
              .join(" · ") || "—",
          small: true,
        },
      ]
    : [];

  return (
    <div className="min-h-svh bg-background">
      <header className="sticky top-0 z-20 border-b bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex h-[60px] max-w-7xl items-center gap-3 px-5 sm:gap-4">
          <Logo />
          <Badge variant="violet" className="hidden gap-1 sm:inline-flex">
            <ShieldCheck className="size-3" /> Platform admin
          </Badge>
          <Button asChild variant="ghost" size="sm" className="ml-auto">
            <Link href="/app">
              <ArrowLeft /> Back to app
            </Link>
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-7xl space-y-6 px-5 py-7 sm:px-8">
        <div className="space-y-1.5 animate-rise">
          <h1 className="type-page-title">
            Platform admin
          </h1>
          <p className="text-[0.9375rem] text-muted-foreground">
            Organizations, integration keys and the prices every customer sees.
          </p>
        </div>
        <Tabs
          value={tab}
          onValueChange={(v) => {
            setTab(v as Tab);
            window.history.replaceState(
              null,
              "",
              v === "overview" ? "/admin" : `/admin?tab=${v}`,
            );
          }}
        >
          <div className="-mx-1 overflow-x-auto px-1 py-1 animate-rise [--i:1] [scrollbar-width:none]">
            <TabsList>
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="keys">API keys &amp; integrations</TabsTrigger>
              <TabsTrigger value="pricing">Plans &amp; pricing</TabsTrigger>
            </TabsList>
          </div>
          <TabsContent value="keys" className="mt-5 animate-rise">
            <CredentialsPanel initialGroup={initialGroup} />
          </TabsContent>
          <TabsContent value="pricing" className="mt-5 animate-rise">
            <PricingEditor />
          </TabsContent>
          <TabsContent value="overview" className="mt-5 space-y-6 *:animate-rise">
            <ImportantLinks redirectUrls={creds.data?.redirectUrls} webhookUrl={creds.data?.webhookUrl} />
            <div className="stagger grid grid-cols-[repeat(auto-fit,minmax(min(100%,190px),1fr))] gap-3.5">
              {!s
                ? Array.from({ length: 8 }).map((_, i) => (
                    <div key={i} className="surface-card grid gap-2 p-4">
                      <Skeleton className="h-3.5 w-24" />
                      <Skeleton className="h-7 w-20" />
                    </div>
                  ))
                : tiles.map((t) => (
                    <div key={t.label} className="surface-card lift grid min-w-0 content-start gap-1 p-4">
                      <div className="truncate text-[0.8125rem] font-semibold text-muted-foreground">
                        {t.label}
                      </div>
                      <div
                        className={
                          t.small
                            ? "mt-0.5 text-sm font-bold"
                            : "type-kpi truncate"
                        }
                      >
                        {t.value}
                      </div>
                      {t.sub && (
                        <div className="truncate text-[0.8125rem] text-muted-foreground">
                          {t.sub}
                        </div>
                      )}
                    </div>
                  ))}
            </div>

            <Card className="gap-0 overflow-hidden py-0">
              <CardHeader className="border-b pt-5 pb-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <CardTitle>Organizations</CardTitle>
                  <Button size="sm" onClick={() => setCreating(true)}>
                    Create account
                  </Button>
                </div>
                <div className="relative mt-2 max-w-sm">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="Search name, slug or owner email…"
                    className="pl-8"
                  />
                </div>
              </CardHeader>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="pl-4">Organization</TableHead>
                      <TableHead>Owner</TableHead>
                      <TableHead>Plan</TableHead>
                      <TableHead className="text-right">Workspaces</TableHead>
                      <TableHead className="text-right">Ad accounts</TableHead>
                      <TableHead className="text-right">Members</TableHead>
                      <TableHead className="text-right">AI tokens</TableHead>
                      <TableHead>Created</TableHead>
                      <TableHead className="pr-4" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {orgs.data?.map((o) => (
                      <TableRow key={o.id}>
                        <TableCell className="pl-4">
                          <div className="font-semibold">{o.name}</div>
                          <div className="font-mono text-xs text-muted-foreground">
                            {o.slug}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="text-sm">{o.owner?.name ?? "—"}</div>
                          <div className="text-xs text-muted-foreground">
                            {o.owner?.email}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1.5">
                            <Badge variant="secondary">
                              {/* A trial with no end date was never granted: the org hasn't bought a plan. */}
                              {o.plan === "TRIAL" && !o.trialEndsAt ? "No plan" : (PLANS[o.plan]?.name ?? o.plan)}
                            </Badge>
                            <Badge variant={SUBSCRIPTION_BADGE[o.subscriptionStatus]?.variant ?? "secondary"} dot>
                              {SUBSCRIPTION_BADGE[o.subscriptionStatus]?.label ?? o.subscriptionStatus}
                            </Badge>
                            {o.locked && o.subscriptionStatus !== "EXPIRED" && (
                              <Badge variant="destructive" dot>Locked</Badge>
                            )}
                          </div>
                          {o.plan === "TRIAL" && o.trialEndsAt && (
                            <div className="mt-0.5 text-xs text-muted-foreground">
                              ends {longDate(o.trialEndsAt.slice(0, 10))}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular">
                          {o.counts.workspaces}
                        </TableCell>
                        <TableCell className="text-right tabular">
                          {o.counts.adAccounts}
                        </TableCell>
                        <TableCell className="text-right tabular">
                          {o.counts.members}
                        </TableCell>
                        <TableCell
                          className={
                            o.aiTokenBalance <= 0
                              ? "text-right font-medium text-destructive tabular"
                              : "text-right tabular"
                          }
                        >
                          {tokenCount(Math.max(0, o.aiTokenBalance))}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {timeAgo(o.createdAt)}
                        </TableCell>
                        <TableCell className="pr-4 text-right">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`Manage ${o.name}`}
                              >
                                <MoreHorizontal />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuLabel className="text-xs text-muted-foreground">
                                Set plan
                              </DropdownMenuLabel>
                              {(["STARTER", "GROWTH", "AGENCY"] as const).map(
                                (p) => (
                                  <DropdownMenuItem
                                    key={p}
                                    disabled={o.plan === p}
                                    onSelect={() =>
                                      update(
                                        o,
                                        { plan: p },
                                        `Moved to ${PLANS[p].name}`,
                                      )
                                    }
                                  >
                                    {PLANS[p].name}
                                  </DropdownMenuItem>
                                ),
                              )}
                              <DropdownMenuSeparator />
                              <DropdownMenuItem onSelect={() => setGranting(o)}>
                                Give AI tokens…
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              {/* On a paying or complimentary plan this would downgrade the organization to a trial. */}
                              {(o.plan === "TRIAL" || o.subscriptionStatus === "EXPIRED") && (
                                <DropdownMenuItem
                                  onSelect={() =>
                                    update(
                                      o,
                                      {
                                        plan: "TRIAL",
                                        subscriptionStatus: "TRIALING",
                                        extendTrialDays: 14,
                                      },
                                      "Trial extended by 14 days",
                                    )
                                  }
                                >
                                  Extend trial 14 days
                                </DropdownMenuItem>
                              )}
                              {o.subscriptionStatus !== "EXPIRED" && (
                                <DropdownMenuItem
                                  variant="destructive"
                                  onSelect={() =>
                                    update(
                                      o,
                                      { subscriptionStatus: "EXPIRED" },
                                      "Subscription expired",
                                      true,
                                    )
                                  }
                                >
                                  Mark expired
                                </DropdownMenuItem>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </Card>

            <Card className="gap-0 py-0">
              <CardHeader className="border-b pt-5 pb-4">
                <CardTitle>Recent sync failures</CardTitle>
                <CardDescription>
                  Connections that failed to sync, across all organizations.
                </CardDescription>
              </CardHeader>
              {failures.data?.length === 0 ? (
                <p className="flex items-center justify-center gap-2 px-6 py-8 text-center text-sm font-medium text-success">
                  <span aria-hidden className="size-2 rounded-full bg-success" />
                  No sync failures. Everything is healthy.
                </p>
              ) : (
                <ul className="stagger divide-y">
                  {failures.data?.filter((f) => isPlatformShown(f.platform)).map((f) => (
                    <li key={f.id} className="flex items-start gap-3 px-5 py-3 transition-colors duration-150 hover:bg-[color-mix(in_oklch,var(--destructive-soft)_40%,var(--card))] sm:px-6">
                      <PlatformIcon platform={f.platform} size="sm" />
                      <div className="min-w-0 flex-1 text-sm">
                        <div className="font-semibold">
                          {f.org.name} · {PLATFORM_INFO[f.platform].name}
                          {f.login && ` · ${f.login}`}
                        </div>
                        <div className="truncate text-destructive">
                          {f.error}
                        </div>
                      </div>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {timeAgo(f.startedAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </TabsContent>
        </Tabs>
      </main>
      <GrantTokensDialog org={granting} onClose={() => setGranting(null)} />
      <CreateAccountDialog open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}

function CreateAccountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [access, setAccess] = useState<"free" | "paid">("paid");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    try {
      await api("/admin/accounts", {
        method: "POST",
        body: { name, email, companyName, access },
      });
      toast.success(access === "free" ? "Free account created" : "Account created", {
        description: `We emailed ${email} a link to set their password (valid for 24 hours).`,
      });
      await queryClient.invalidateQueries({ queryKey: ["admin-orgs"] });
      await queryClient.invalidateQueries({ queryKey: ["admin-stats"] });
      setName("");
      setEmail("");
      setCompanyName("");
      setAccess("paid");
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Create account</DialogTitle>
          <DialogDescription>
            We email them a link to choose their own password. You decide whether this organization is free or has to buy a plan.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <FormField id="acct-name" label="Full name">
            <Input id="acct-name" value={name} onChange={(e) => setName(e.target.value)} />
          </FormField>
          <FormField id="acct-company" label="Organization">
            <Input id="acct-company" value={companyName} onChange={(e) => setCompanyName(e.target.value)} />
          </FormField>
          <FormField id="acct-email" label="Email" hint="The set-password link goes here and expires in 24 hours. After that they can use Forgot password.">
            <Input id="acct-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </FormField>
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" aria-pressed={access === "paid"} variant={access === "paid" ? "default" : "outline"} onClick={() => setAccess("paid")}>
              Paid
            </Button>
            <Button type="button" aria-pressed={access === "free"} variant={access === "free" ? "default" : "outline"} onClick={() => setAccess("free")}>
              Free
            </Button>
          </div>
          <p key={access} className="rounded-lg bg-sunken px-3 py-2 text-xs text-muted-foreground animate-rise">
            {access === "free"
              ? "Full access now, no invoice. You can change the plan later from this list."
              : "They can sign in, but the workspace stays read-only until they choose a plan."}
          </p>
        </div>
        <DialogFooter>
          <Button onClick={() => void submit()} loading={busy} disabled={name.trim().length < 2 || companyName.trim().length < 2 || !email.includes("@")}>
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function GrantTokensDialog({
  org,
  onClose,
}: {
  org: AdminOrg | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [tokens, setTokens] = useState("100000");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!org) return;
    setBusy(true);
    try {
      await api(`/admin/orgs/${org.id}/ai-tokens`, {
        method: "POST",
        body: { tokens: Number(tokens), note },
      });
      toast.success(
        Number(tokens) > 0 ? "AI tokens added" : "AI tokens removed",
        { description: org.name },
      );
      await queryClient.invalidateQueries({ queryKey: ["admin-orgs"] });
      setNote("");
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={!!org} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Give AI tokens</DialogTitle>
          <DialogDescription>
            {org?.name} has {tokenCount(Math.max(0, org?.aiTokenBalance ?? 0))}{" "}
            tokens. Use a negative number to remove tokens.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <FormField id="tokens" label="Tokens">
            <Input
              id="tokens"
              type="number"
              step={1000}
              value={tokens}
              onChange={(e) => setTokens(e.target.value)}
              className="tabular"
            />
          </FormField>
          <div className="flex flex-wrap gap-1.5">
            {[100_000, 500_000, 1_000_000, 5_000_000].map((n) => (
              <Button
                key={n}
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setTokens(String(n))}
              >
                +{tokenCount(n)}
              </Button>
            ))}
          </div>
          <FormField
            id="note"
            label="Note (optional)"
            hint="Shown in the organization's token history."
          >
            <Input
              id="note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Bonus for annual plan"
              maxLength={200}
            />
          </FormField>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} loading={busy} disabled={!Number(tokens)}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ImportantLinks({
  redirectUrls,
  webhookUrl,
}: {
  redirectUrls?: Partial<Record<Platform, string>>;
  webhookUrl?: string;
}) {
  // Empty while server-rendering and hydrating, so both render the same thing.
  const origin = useSyncExternalStore(() => () => {}, () => window.location.origin, () => "");
  const pages: { label: string; hint: string; href: string }[] = [
    { label: "Platform admin", hint: "This page. Organizations are the table below.", href: `${origin}/admin` },
    { label: "Sign in", hint: "Where a company logs in after an account exists.", href: `${origin}/login` },
    { label: "Public sign-up page", hint: "Companies register themselves here and stay read-only until they choose a plan. To set one up yourself, use Create account above.", href: `${origin}/signup` },
  ];
  const redirects = CREDENTIAL_GROUPS.flatMap((group) => {
    const href = group.platform ? redirectUrls?.[group.platform] : undefined;
    if (!group.needsRedirectUrl || !href || (group.platform && !isPlatformShown(group.platform))) return [];
    return [{ label: `${group.title} redirect`, hint: "Paste this into that platform's OAuth redirect URLs.", href }];
  });
  const rows = webhookUrl
    ? [...pages, ...redirects, { label: "Razorpay webhook", hint: "Paste this as the payment webhook URL.", href: webhookUrl }]
    : [...pages, ...redirects];

  return (
    <Card className="gap-0 overflow-hidden py-0">
      <CardHeader className="border-b pt-5 pb-4">
        <CardTitle>Important links</CardTitle>
        <CardDescription>Links to share or paste elsewhere. Copy a redirect URL when a platform asks for one.</CardDescription>
      </CardHeader>
      <ul className="divide-y">
        {rows.map((row) => (
          <li key={row.label} className="flex items-center gap-3 px-5 py-3 transition-colors duration-150 hover:bg-[color-mix(in_oklch,var(--primary-soft)_35%,var(--card))]">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold">{row.label}</div>
              <div className="mt-0.5 w-fit max-w-full truncate rounded-md bg-sunken px-1.5 py-0.5 font-mono text-xs text-muted-foreground" title={row.href}>{row.href || "—"}</div>
              <div className="mt-0.5 text-xs text-muted-foreground">{row.hint}</div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!row.href}
              onClick={async () => {
                if (await copyText(row.href)) toast.success("Copied", { description: row.label });
                else toast.error("Couldn't copy the link", { description: "Select the link and copy it by hand." });
              }}
            >
              <Copy /> Copy
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
