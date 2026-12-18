"use client";

import { BRAND } from "@ashniva/shared";
import { Building2 } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { useParams, usePathname } from "next/navigation";
import { useEffect } from "react";
import { LogoMark } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { useMe } from "@/lib/queries";
import { SETTINGS_PAGES } from "@/lib/settings-pages";
import { AppSidebar, pageLabel } from "./app-sidebar";
import { CopilotButton } from "@/components/copilot/copilot-panel";
import { AgentBubble } from "@/components/agent/agent-bubble";
import { SupportButton } from "@/components/support/support-button";
import { CommandMenu } from "./command-menu";
import { NotificationsBell } from "./notifications-bell";
import { EmptyState, ErrorState } from "./states";
import { VerifyEmailBanner } from "./verify-email-banner";
import { LAST_WORKSPACE_KEY, WorkspaceProvider } from "./workspace-context";

export function AppShell({ children }: { children: React.ReactNode }) {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const me = useMe();

  const pathname = usePathname();
  const org = me.data?.orgs.find((o) => o.workspaces.some((w) => w.id === workspaceId));
  const workspace = org?.workspaces.find((w) => w.id === workspaceId);

  useEffect(() => {
    if (workspace) {
      try {
        localStorage.setItem(LAST_WORKSPACE_KEY, workspace.id);
      } catch {
        /* storage unavailable */
      }
      document.title = `${workspace.name} · ${BRAND.name}`;
    }
  }, [workspace]);

  if (me.isPending) return <ShellSkeleton />;
  if (me.isError) {
    return (
      <div className="flex min-h-svh items-center justify-center">
        <ErrorState message={me.error.message} onRetry={() => me.refetch()} />
      </div>
    );
  }
  if (!org || !workspace) {
    return (
      <div className="flex min-h-svh items-center justify-center">
        <EmptyState
          icon={Building2}
          title="Workspace not found"
          description="It may have been archived, or you no longer have access to it."
          action={
            <Button asChild>
              <Link href="/app">Go to my workspace</Link>
            </Button>
          }
        />
      </div>
    );
  }

  // /w/<id>/<segment>/…: the last part of the breadcrumb, and a way back to that section.
  const segment = pathname.split("/")[3];
  const page = pageLabel(segment);
  // Settings has its own pages: the breadcrumb ends on the one you are on.
  const subPage = segment === "settings" ? SETTINGS_PAGES[pathname.split("/")[4] ?? ""] : undefined;

  return (
    <WorkspaceProvider me={me.data} org={org} workspace={workspace}>
      <SidebarProvider>
        <AppSidebar />
        <SidebarInset className="min-w-0">
          <header className="sticky top-0 z-20 flex h-15 shrink-0 items-center gap-2 border-b bg-background/80 px-2.5 backdrop-blur-[12px] supports-[backdrop-filter]:bg-background/70 sm:gap-2.5 sm:px-5">
            <SidebarTrigger className="text-muted-foreground" />
            <div className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
              <span className="hidden truncate sm:inline">{org.name}</span>
              <span className="hidden sm:inline" aria-hidden>
                /
              </span>
              <span className={cn("truncate", page ? "hidden md:inline" : "font-bold text-foreground")}>{workspace.name}</span>
              {page && (
                <>
                  <span className="hidden md:inline" aria-hidden>
                    /
                  </span>
                  <Link href={`/w/${workspace.id}/${segment}`} className={cn("truncate hover:underline", subPage ? "hidden sm:inline" : "font-bold text-foreground")}>
                    {page}
                  </Link>
                  {subPage && (
                    <>
                      <span className="hidden sm:inline" aria-hidden>
                        /
                      </span>
                      <span className="truncate font-bold text-foreground">{subPage}</span>
                    </>
                  )}
                </>
              )}
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
              <CommandMenu />
              <CopilotButton />
              <SupportButton orgId={org.id} />
              <NotificationsBell />
            </div>
          </header>
          {!me.data.user.emailVerified && <VerifyEmailBanner email={me.data.user.email} />}
          {/* Not on the page where the plan is chosen: it already says so. */}
          {org.locked && !pathname.endsWith("/settings/billing") && (
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-warning/25 bg-warning-soft px-4 py-2.5 text-center text-sm">
              <span className="font-medium">
                {org.plan === "TRIAL" && org.trialEndsAt
                  ? "Your free trial has ended."
                  : org.plan === "TRIAL"
                    ? "Choose a plan to use this workspace."
                    : "Your subscription is inactive."}
              </span>
              <span className="text-muted-foreground">Your data is safe and read-only until you choose a plan.</span>
              {org.role === "OWNER" && (
                <Link href={`/w/${workspace.id}/settings/billing`} className="rounded-md font-semibold text-primary underline decoration-transparent underline-offset-3 transition-colors hover:decoration-current">
                  View plans →
                </Link>
              )}
            </div>
          )}
          <div className="flex-1 px-3.5 pt-5 pb-20 sm:px-6 sm:pt-7 sm:pb-16 lg:px-9">
            <div className="mx-auto w-full max-w-[1400px]">{children}</div>
          </div>
        </SidebarInset>
        <AgentBubble />
      </SidebarProvider>
    </WorkspaceProvider>
  );
}

function ShellSkeleton() {
  return (
    <div className="flex min-h-svh" role="status" aria-busy="true" aria-label="Loading workspace">
      <div className="hidden w-64 flex-col gap-2 border-r bg-sidebar px-3 py-3.5 md:flex">
        <div className="flex items-center gap-2.5 p-2">
          <LogoMark />
          <div className="space-y-1.5">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-2.5 w-20" />
          </div>
        </div>
        <div className="mt-4 space-y-1.5">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-9.5 w-full rounded-lg" />
          ))}
        </div>
      </div>
      <div className="flex-1">
        <div className="h-15 border-b" />
        <div className="space-y-5 px-3.5 py-5 sm:px-6 sm:py-7 lg:px-9">
          <Skeleton className="h-8 w-56" />
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,190px),1fr))] gap-3.5">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-32 rounded-xl" />
            ))}
          </div>
          <Skeleton className="h-80 rounded-xl" />
        </div>
      </div>
    </div>
  );
}
