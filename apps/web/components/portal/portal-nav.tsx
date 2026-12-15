"use client";

/**
 * Client portal navigation and page frame.
 *
 * PORTAL_NAV is the one list of the portal's sections: add an entry to add a section (with an
 * optional count from /work/summary or your own hook). Pages other than the dashboard use
 * <PortalFrame>, which brings the branded header, the workspace picker (remembered across
 * pages), this navigation and the footer.
 */
import type { PortalMeDTO } from "@ashniva/shared";
import { useQuery } from "@tanstack/react-query";
import { FileX, LogOut } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { EmptyState } from "@/components/app/states";
import { PortalBrand, PortalFooter, usePortalInfo } from "@/components/portal/portal-shell";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { portalApi } from "@/lib/portal-api";
import { cn } from "@/lib/utils";

export interface PortalWorkSummary {
  approvalsWaiting: number;
  openTasks: number;
}

export interface PortalNavItem {
  /** Path on the portal's own domain ("/" is the dashboard) */
  href: string;
  label: string;
  /** A number shown next to the label (hidden when 0) */
  count?: (summary: PortalWorkSummary | undefined) => number | undefined;
  /** Shown only when the agency has shared at least one dashboard */
  needsDashboards?: boolean;
}

export const PORTAL_NAV: PortalNavItem[] = [
  { href: "/", label: "Dashboard" },
  { href: "/dashboards", label: "Dashboards", needsDashboards: true },
  { href: "/approvals", label: "Approvals", count: (s) => s?.approvalsWaiting },
  { href: "/requests", label: "Requests", count: (s) => s?.openTasks },
  { href: "/changes", label: "What we changed" }, // Change log
  { href: "/reviews", label: "Reviews" }, // Meeting decks and feedback
];

const WS_KEY = "portal-workspace";

/** The workspace the client is looking at, remembered across portal pages. */
export function usePortalWorkspaceChoice(): [string | null, (id: string) => void] {
  // Read once on mount; what's shown first is the loading state either way, so server and browser markup match.
  const [id, setId] = useState<string | null>(() => {
    try {
      return typeof window === "undefined" ? null : window.localStorage.getItem(WS_KEY);
    } catch {
      return null;
    }
  });
  const choose = useCallback((next: string) => {
    setId(next);
    try {
      window.localStorage.setItem(WS_KEY, next);
    } catch {
      // storage blocked
    }
  }, []);
  return [id, choose];
}

/** Page paths are served from /portal/* behind the agency's domain; compare without that prefix. */
const portalPath = (p: string) => p.replace(/^\/portal(?=\/|$)/, "") || "/";

export function PortalNav({ workspaceId }: { workspaceId?: string | null }) {
  const pathname = portalPath(usePathname() ?? "/");
  const summary = useQuery({
    queryKey: ["portal", workspaceId, "work-summary"],
    queryFn: () => portalApi<PortalWorkSummary>(`/w/${workspaceId}/work/summary`),
    enabled: !!workspaceId,
    refetchInterval: 60_000,
  });
  const dashboards = useQuery({
    queryKey: ["portal", workspaceId, "dashboards"],
    queryFn: () => portalApi<{ id: string }[]>(`/w/${workspaceId}/dashboards`),
    enabled: !!workspaceId,
    staleTime: 5 * 60_000,
  });
  return (
    <nav aria-label="Portal" className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 pb-2 sm:px-5">
      {PORTAL_NAV.filter((item) => !item.needsDashboards || (dashboards.data?.length ?? 0) > 0).map((item) => {
        const active = item.href === "/" ? pathname === "/" : pathname === item.href || pathname.startsWith(`${item.href}/`);
        const n = item.count?.(summary.data);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn("inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold", active ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground")}
          >
            {item.label}
            {!!n && <span className="rounded-full bg-primary px-1.5 text-[11px] leading-5 text-primary-foreground">{n}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

/** Header, navigation and footer around a portal page; `children` gets the chosen workspace. */
export function PortalFrame({ children }: { children: (ws: PortalMeDTO["workspaces"][number], me: PortalMeDTO) => React.ReactNode }) {
  const info = usePortalInfo();
  const router = useRouter();
  const me = useQuery({ queryKey: ["portal-me"], queryFn: () => portalApi<PortalMeDTO>("/me"), retry: false });
  const [workspaceId, setWorkspaceId] = usePortalWorkspaceChoice();
  const ws = me.data?.workspaces.find((w) => w.id === workspaceId) ?? me.data?.workspaces[0];

  useEffect(() => {
    if (me.error && (me.error as { status?: number }).status === 401) router.replace("/login");
  }, [me.error, router]);

  async function signOut() {
    await portalApi("/auth/logout", { method: "POST" }).catch(() => undefined);
    router.replace("/login");
  }

  return (
    <div className="flex min-h-svh flex-col">
      <header className="sticky top-0 z-30 border-b bg-card/85 backdrop-blur-md" style={{ borderTop: `3px solid ${info.color}` }}>
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
          <PortalBrand />
          <div className="flex flex-wrap items-center gap-2">
            {me.data && me.data.workspaces.length > 1 && (
              <select aria-label="Workspace" className="h-9 max-w-[220px] rounded-lg border bg-card px-2.5 text-sm font-medium" value={ws?.id} onChange={(e) => setWorkspaceId(e.target.value)}>
                {me.data.workspaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            )}
            <Button variant="ghost" size="sm" onClick={() => void signOut()} aria-label="Sign out">
              <LogOut />
              <span className="hidden sm:inline">Sign out</span>
            </Button>
          </div>
        </div>
        <PortalNav workspaceId={ws?.id} />
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-6 sm:px-5 sm:py-8">
        {me.isError && (me.error as { status?: number }).status !== 401 ? (
          <EmptyState icon={FileX} title="Couldn't load this page" description="Try again in a moment." />
        ) : !me.data ? (
          <Skeleton className="h-64 rounded-xl" />
        ) : !ws ? (
          <EmptyState icon={FileX} title="Nothing to show yet" description="Your agency hasn't shared anything with you yet." />
        ) : (
          children(ws, me.data)
        )}
      </main>
      <PortalFooter />
    </div>
  );
}

/**
 * Finds which of the client's workspaces holds an item (email links don't name the workspace):
 * the chosen workspace first, then the others.
 */
export async function findInWorkspaces<T>(workspaceIds: string[], fetchOne: (workspaceId: string) => Promise<T>): Promise<{ workspaceId: string; item: T }> {
  let last: unknown = null;
  for (const id of workspaceIds) {
    try {
      return { workspaceId: id, item: await fetchOne(id) };
    } catch (err) {
      last = err;
      if ((err as { status?: number }).status !== 404) throw err;
    }
  }
  throw last ?? new Error("Not found");
}
