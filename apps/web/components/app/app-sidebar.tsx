"use client";

import { differenceInCalendarDays, parseISO } from "date-fns";
import {
  Bell,
  Bot,
  Check,
  ChevronsUpDown,
  ClipboardCheck,
  FileImage,
  FileText,
  History,
  LayoutDashboard,
  LayoutPanelTop,
  LayoutGrid,
  LayoutTemplate,
  ListTodo,
  LogOut,
  Contact,
  Megaphone,
  Monitor,
  Moon,
  Plug,
  Plus,
  Radio,
  Globe,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sun,
  UserRound,
  Wallet,
  UserPlus,
  Receipt, // Client billing
  Timer, // Time log
  Store, // Offline sales
  QrCode, // Links & QR codes
  Lightbulb, // Creative insights
  HeartPulse, // Client health
  ScrollText, // Change log
  Presentation, // Meeting decks
  BookCopy, // Playbooks
  CalendarRange, // Media plan
  UsersRound, // Team workload
  WandSparkles, // AI campaign agent
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useQueryClient } from "@tanstack/react-query";
import type { Permission } from "@ashniva/shared";
import { LogoMark } from "@/components/brand";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { api } from "@/lib/api";
import { initials } from "@/lib/format";
import { useWorkspaceLimit } from "@/lib/plan-limits";
import { useWorkspace } from "./workspace-context";

const NAV_GROUPS = [
  {
    label: "Analyze",
    items: [
      { href: "overview", label: "Overview", icon: LayoutDashboard },
      { href: "site", label: "Site analytics", icon: Globe, permission: "data:view" },
      { href: "dashboards", label: "Dashboards", icon: LayoutPanelTop, permission: "data:view" },
      { href: "reports", label: "Reports", icon: FileText },
      { href: "ltv", label: "LTV & true ROAS", icon: ShoppingBag, permission: "data:view" },
      { href: "creative-insights", label: "Creative insights", icon: Lightbulb, permission: "data:view" }, // Creative analytics + competitor ads
      { href: "offline-sales", label: "Offline sales", icon: Store, permission: "data:view" }, // Offline sales import
      { href: "alerts", label: "Alerts", icon: Bell },
    ],
  },
  {
    label: "Manage",
    items: [
      { href: "campaigns", label: "Campaigns", icon: Megaphone },
      { href: "agent", label: "AI Campaign Agent", icon: WandSparkles, permission: "campaigns:edit" }, // Ashniva
      { href: "formats", label: "Ad formats", icon: LayoutGrid, permission: "campaigns:edit" },
      { href: "leads", label: "Leads", icon: Contact },
      { href: "pages", label: "Landing pages", icon: LayoutTemplate, permission: "data:view" },
      { href: "links", label: "Links & QR codes", icon: QrCode, permission: "data:view" }, // UTM builder, short links, QR codes
      { href: "conversions", label: "Conversions", icon: Radio },
      { href: "creatives", label: "Creatives", icon: FileImage },
      { href: "spend", label: "Spend & billing", icon: Wallet },
      { href: "automations", label: "Automations", icon: Bot },
      { href: "onboarding", label: "Client onboarding", icon: UserPlus, permission: "workspaces:manage" }, // Client onboarding
    ],
  },
  {
    label: "Client work",
    items: [
      { href: "tasks", label: "Tasks", icon: ListTodo, permission: "tasks:manage" },
      { href: "approvals", label: "Client approvals", icon: ClipboardCheck, permission: "tasks:manage" },
      { href: "billing", label: "Client billing", icon: Receipt, permission: "client_billing:manage" }, // Client billing
      { href: "time", label: "Time log", icon: Timer, permission: "campaigns:edit" }, // Client billing: hours per client
      { href: "health", label: "Client health", icon: HeartPulse, permission: "client_health:view" }, // Client health
      { href: "changes", label: "What we changed", icon: ScrollText, permission: "tasks:manage" }, // Change log
      { href: "decks", label: "Meeting decks", icon: Presentation, permission: "client_health:view" }, // Meeting decks
      { href: "media-plan", label: "Media plan", icon: CalendarRange, permission: "data:view" }, // Media plan and pacing
      { href: "playbooks", label: "Playbooks", icon: BookCopy, permission: "workspaces:manage" }, // Playbooks
      { href: "workload", label: "Team workload", icon: UsersRound, permission: "tasks:manage" }, // Team workload
    ],
  },
] as const satisfies readonly { label: string; items: readonly { href: string; label: string; icon: unknown; permission?: Permission }[] }[];

/** The sidebar's name for a workspace page, from the first part of its path. */
export function pageLabel(segment: string | undefined): string | undefined {
  const setup: Record<string, string> = { integrations: "Integrations", activity: "Activity log", settings: "Settings" };
  return NAV_GROUPS.flatMap((g) => g.items as readonly { href: string; label: string }[]).find((i) => i.href === segment)?.label ?? setup[segment ?? ""];
}

export function AppSidebar() {
  const { me, workspace, can } = useWorkspace();
  const pathname = usePathname();
  const base = `/w/${workspace.id}`;
  const isActive = (href: string) => pathname === `${base}/${href}` || pathname.startsWith(`${base}/${href}/`);

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="px-3 pt-3.5 pb-0">
        <WorkspaceSwitcher />
      </SidebarHeader>

      <SidebarContent>
        {NAV_GROUPS.map((group) => (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.filter((item) => !("permission" in item) || can(item.permission)).map((item) => (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton asChild isActive={isActive(item.href)} tooltip={item.label}>
                      <Link href={`${base}/${item.href}`}>
                        <item.icon />
                        <span>{item.label}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}

        <SidebarGroup>
          <SidebarGroupLabel>Setup</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={isActive("integrations")} tooltip="Integrations">
                  <Link href={`${base}/integrations`}>
                    <Plug />
                    <span>Integrations</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
              {can("audit:view") && (
                <SidebarMenuItem>
                  <SidebarMenuButton asChild isActive={isActive("activity")} tooltip="Activity log">
                    <Link href={`${base}/activity`}>
                      <History />
                      <span>Activity log</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {me.user.isSuperAdmin && (
          <SidebarGroup>
            <SidebarGroupLabel>Platform</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton asChild isActive={pathname.startsWith("/admin")} tooltip="Platform admin">
                    <Link href="/admin">
                      <ShieldCheck />
                      <span>Platform admin</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}

        <SidebarGroup className="mt-auto">
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={isActive("settings")} tooltip="Settings">
                  <Link href={`${base}/settings`}>
                    <Settings />
                    <span>Settings</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <TrialCard />
        <UserMenu />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

function WorkspaceSwitcher() {
  const { me, org, workspace, can } = useWorkspace();
  const wsLimit = useWorkspaceLimit();
  const { isMobile } = useSidebar();
  const router = useRouter();

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg" className="data-[state=open]:bg-sidebar-accent">
              <LogoMark className="size-8" />
              <div className="grid flex-1 text-left leading-tight">
                <span className="truncate text-sm font-bold text-sidebar-accent-foreground">{workspace.name}</span>
                <span className="truncate text-[0.8125rem] text-sidebar-foreground">{org.name}</span>
              </div>
              <ChevronsUpDown className="ml-auto size-4! text-sidebar-foreground" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-(--radix-dropdown-menu-trigger-width) min-w-64"
            align="start"
            side={isMobile ? "bottom" : "right"}
            sideOffset={6}
          >
            {me.orgs.map((o) => (
              <DropdownMenuGroup key={o.id}>
                <DropdownMenuLabel className="text-xs text-muted-foreground">{o.name}</DropdownMenuLabel>
                {o.workspaces.map((w) => (
                  <DropdownMenuItem key={w.id} onSelect={() => router.push(`/w/${w.id}/overview`)} className="gap-2.5">
                    <span className="flex size-7 items-center justify-center rounded-lg bg-sky-soft text-[10px] font-extrabold text-sky-ink">
                      {initials(w.name)}
                    </span>
                    <span className="flex-1 truncate">{w.name}</span>
                    {w.id === workspace.id && <Check className="size-4 text-primary" />}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            ))}
            {can("workspaces:manage") && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={() => router.push(wsLimit.atLimit ? `/w/${workspace.id}/settings/billing` : `/w/${workspace.id}/settings/workspaces?new=1`)}
                  className="gap-2.5"
                >
                  <span className="flex size-7 items-center justify-center rounded-lg border border-dashed border-input">
                    <Plus className="size-3.5" />
                  </span>
                  <span className="flex flex-col">
                    <span>New workspace</span>
                    {wsLimit.atLimit && <span className="text-xs text-muted-foreground">Plan limit reached. View plans</span>}
                  </span>
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

function TrialCard() {
  const { org, workspace } = useWorkspace();
  const { state } = useSidebar();
  if (org.plan !== "TRIAL" || !org.trialEndsAt || state === "collapsed") return null;
  const days = Math.max(0, differenceInCalendarDays(parseISO(org.trialEndsAt), new Date()));
  return (
    <div className="mx-0.5 mt-2.5 mb-1.5 rounded-2xl border bg-linear-160 from-primary-soft to-[color-mix(in_oklch,var(--lilac-soft)_60%,var(--card))] p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-bold text-sidebar-accent-foreground">Free trial</span>
        <Badge className="h-[22px] px-2 text-[11px]">
          {days} {days === 1 ? "day" : "days"} left
        </Badge>
      </div>
      <p className="mt-1 mb-2.5 text-[0.8125rem] leading-snug text-sidebar-foreground">Upgrade to keep syncing your ad accounts.</p>
      <Button asChild size="sm" className="w-full">
        <Link href={`/w/${workspace.id}/settings/billing`}>View plans</Link>
      </Button>
    </div>
  );
}

function UserMenu() {
  const { me, workspace } = useWorkspace();
  const { isMobile } = useSidebar();
  const { theme, setTheme } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();

  async function signOut() {
    await api("/auth/logout", { method: "POST" }).catch(() => undefined);
    queryClient.clear();
    router.replace("/login");
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg" className="data-[state=open]:bg-sidebar-accent">
              <Avatar className="size-8 rounded-[10px] after:rounded-[10px]">
                <AvatarFallback className="rounded-[10px] bg-primary-soft text-xs font-extrabold text-primary-ink">
                  {initials(me.user.name)}
                </AvatarFallback>
              </Avatar>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-bold text-sidebar-accent-foreground">{me.user.name}</span>
                <span className="truncate text-[0.8125rem] text-sidebar-foreground">{me.user.email}</span>
              </div>
              <ChevronsUpDown className="ml-auto size-4! text-sidebar-foreground" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="min-w-56" side={isMobile ? "bottom" : "right"} align="end" sideOffset={6}>
            <DropdownMenuLabel className="font-normal">
              <div className="text-sm font-bold text-foreground">{me.user.name}</div>
              <div className="text-xs text-muted-foreground">{me.user.email}</div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => router.push(`/w/${workspace.id}/settings/profile`)}>
              <UserRound /> Profile
            </DropdownMenuItem>
            {me.user.isSuperAdmin && (
              <DropdownMenuItem onSelect={() => router.push("/admin")}>
                <ShieldCheck /> Platform admin
              </DropdownMenuItem>
            )}
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <Sun /> Appearance
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
                  <DropdownMenuRadioItem value="light">
                    <Sun /> Light
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="dark">
                    <Moon /> Dark
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="system">
                    <Monitor /> System
                  </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={signOut}>
              <LogOut /> Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
