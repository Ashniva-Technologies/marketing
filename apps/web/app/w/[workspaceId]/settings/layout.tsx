"use client";

import { SETTINGS_PAGES } from "@/lib/settings-pages";
import { Bell, BellRing, Building2, CreditCard, Globe, KeyRound, Layers, MessagesSquare, Palette, Sparkles, UserRound, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { useWorkspace } from "@/components/app/workspace-context";
import { cn } from "@/lib/utils";

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const { workspace, org, can } = useWorkspace();
  const client = org.role === "CLIENT";
  const pathname = usePathname();
  const base = `/w/${workspace.id}/settings`;

  const items = [
    { href: "general", label: SETTINGS_PAGES.general, icon: Building2, show: true },
    { href: "workspaces", label: SETTINGS_PAGES.workspaces, icon: Layers, show: true },
    { href: "team", label: SETTINGS_PAGES.team, icon: Users, show: !client },
    { href: "branding", label: SETTINGS_PAGES.branding, icon: Palette, show: can("org:update") },
    { href: "portal", label: SETTINGS_PAGES.portal, icon: Globe, show: can("org:update") },
    { href: "client-updates", label: SETTINGS_PAGES["client-updates"], icon: MessagesSquare, show: can("campaigns:edit") },
    { href: "alerts", label: SETTINGS_PAGES.alerts, icon: BellRing, show: can("org:update") },
    { href: "api-keys", label: SETTINGS_PAGES["api-keys"], icon: KeyRound, show: can("org:update") },
    { href: "billing", label: SETTINGS_PAGES.billing, icon: CreditCard, show: can("billing:manage") },
    { href: "ai", label: SETTINGS_PAGES.ai, icon: Sparkles, show: !client },
    { href: "profile", label: SETTINGS_PAGES.profile, icon: UserRound, show: true },
    { href: "notifications", label: SETTINGS_PAGES.notifications, icon: Bell, show: true },
  ].filter((i) => i.show);

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" description="Manage your organization, workspaces, team and account." />
      <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)] lg:items-start lg:gap-8">
        <nav
          aria-label="Settings"
          className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 animate-rise [--i:1] [scrollbar-width:none] lg:sticky lg:top-24 lg:mx-0 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:px-0"
        >
          {items.map((i) => {
            const active = pathname.startsWith(`${base}/${i.href}`);
            return (
              <Link
                key={i.href}
                href={`${base}/${i.href}`}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex h-[38px] shrink-0 items-center gap-2.5 rounded-lg px-2.5 text-sm whitespace-nowrap outline-none transition-[background-color,color,transform] duration-200 ease-soft focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-[0.98]",
                  active ? "bg-accent bg-primary-soft! font-bold text-primary-ink" : "font-medium text-muted-foreground hover:bg-card hover:text-foreground",
                )}
              >
                <i.icon className={cn("size-4", active && "text-primary dark:text-primary-ink")} />
                {i.label}
              </Link>
            );
          })}
        </nav>
        <div className="min-w-0 max-w-3xl *:stagger" key={pathname}>
          {children}
        </div>
      </div>
    </div>
  );
}
