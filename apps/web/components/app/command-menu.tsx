"use client";

import { isPlatformShown, planHasFeature } from "@ashniva/shared";
import { Bot, Contact, FileText, History, LayoutDashboard, LayoutGrid, LayoutPanelTop, Plus, Megaphone, Moon, Plug, Search, Settings, ShieldCheck, Sun, Users, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useEffect, useState, useSyncExternalStore } from "react";
import { PlatformIcon } from "@/components/platform-icon";
import { Button } from "@/components/ui/button";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import { useCampaigns } from "@/lib/queries";
import { useDashboards } from "@/lib/studio-queries";
import { useWorkspace } from "./workspace-context";

/** ⌘K palette: jump to pages, campaigns and workspaces. */
export function CommandMenu() {
  const [open, setOpen] = useState(false);
  // Server render assumes a Mac, then the browser's real answer takes over without a hydration mismatch.
  const mac = useSyncExternalStore(
    () => () => {},
    () => /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent),
    () => true,
  );
  const router = useRouter();
  const { me, org, workspace, can } = useWorkspace();
  const { setTheme, resolvedTheme } = useTheme();
  const campaigns = useCampaigns(workspace.id, {});
  const hasDashboards = planHasFeature(org.plan, "dashboards") && can("data:view");
  const dashboards = useDashboards(workspace.id, open && hasDashboards);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const go = (href: string) => {
    setOpen(false);
    router.push(href);
  };
  const base = `/w/${workspace.id}`;

  return (
    <>
      <Button
        variant="outline"
        onClick={() => setOpen(true)}
        className="h-9.5 w-10 justify-center gap-2 bg-card px-0 font-medium text-muted-foreground hover:translate-y-0 hover:border-primary hover:text-muted-foreground md:w-56 md:justify-start md:pr-2 md:pl-3 lg:w-64"
      >
        <Search />
        <span className="hidden md:inline">Search…</span>
        <kbd className="kbd ml-auto hidden gap-0.5 md:inline-flex">
          {mac ? "⌘K" : "Ctrl K"}
        </kbd>
      </Button>
      <CommandDialog open={open} onOpenChange={setOpen} title="Search" description="Jump to a page, campaign or workspace">
        <CommandInput placeholder="Search pages, campaigns, workspaces…" />
        <CommandList>
          <CommandEmpty>No results found.</CommandEmpty>
          <CommandGroup heading="Pages">
            <CommandItem onSelect={() => go(`${base}/overview`)}>
              <LayoutDashboard /> Overview
            </CommandItem>
            <CommandItem onSelect={() => go(`${base}/reports`)}>
              <FileText /> Reports
            </CommandItem>
            <CommandItem onSelect={() => go(`${base}/campaigns`)}>
              <Megaphone /> Campaigns
            </CommandItem>
            {can("campaigns:edit") && (
              <CommandItem onSelect={() => go(`${base}/formats`)}>
                <LayoutGrid /> Ad formats
              </CommandItem>
            )}
            <CommandItem onSelect={() => go(`${base}/leads`)}>
              <Contact /> Leads
            </CommandItem>
            <CommandItem onSelect={() => go(`${base}/spend`)}>
              <Wallet /> Spend &amp; billing
            </CommandItem>
            <CommandItem onSelect={() => go(`${base}/automations`)}>
              <Bot /> Automations
            </CommandItem>
            <CommandItem onSelect={() => go(`${base}/integrations`)}>
              <Plug /> Integrations
            </CommandItem>
            {can("audit:view") && (
              <CommandItem onSelect={() => go(`${base}/activity`)}>
                <History /> Activity log
              </CommandItem>
            )}
            <CommandItem onSelect={() => go(`${base}/settings/team`)}>
              <Users /> Team members
            </CommandItem>
            <CommandItem onSelect={() => go(`${base}/settings`)}>
              <Settings /> Settings
            </CommandItem>
            {me.user.isSuperAdmin && (
              <CommandItem onSelect={() => go("/admin")}>
                <ShieldCheck /> Platform admin
              </CommandItem>
            )}
          </CommandGroup>
          {hasDashboards && (
            <CommandGroup heading="Dashboards">
              {can("dashboards:edit") && (
                <CommandItem value="new dashboard create" onSelect={() => go(`${base}/dashboards?new=1`)}>
                  <Plus /> New dashboard
                </CommandItem>
              )}
              <CommandItem value="open dashboard dashboards" onSelect={() => go(`${base}/dashboards`)}>
                <LayoutPanelTop /> Open dashboard…
              </CommandItem>
              {(dashboards.data ?? []).slice(0, 30).map((d) => (
                <CommandItem key={d.id} value={`dashboard ${d.name}`} onSelect={() => go(`${base}/dashboards/${d.id}`)}>
                  <LayoutPanelTop /> <span className="truncate">{d.name}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {campaigns.data && campaigns.data.campaigns.length > 0 && (
            <>
              <CommandSeparator />
              <CommandGroup heading="Campaigns">
                {campaigns.data.campaigns.filter((c) => isPlatformShown(c.platform)).slice(0, 50).map((c) => (
                  <CommandItem key={c.id} value={`${c.name} ${c.platform}`} onSelect={() => go(`${base}/campaigns/${c.id}`)}>
                    <PlatformIcon platform={c.platform} size="xs" />
                    <span className="truncate">{c.name}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </>
          )}
          {me.orgs.some((o) => o.workspaces.length > 1) && (
            <>
              <CommandSeparator />
              <CommandGroup heading="Switch workspace">
                {me.orgs.flatMap((o) =>
                  o.workspaces.map((w) => (
                    <CommandItem key={w.id} value={`workspace ${w.name} ${o.name}`} onSelect={() => go(`/w/${w.id}/overview`)}>
                      <span className="flex size-5 items-center justify-center rounded-md bg-sky-soft text-[10px] font-extrabold text-sky-ink">
                        {w.name[0]}
                      </span>
                      {w.name}
                      <span className="text-xs text-muted-foreground">{o.name}</span>
                    </CommandItem>
                  )),
                )}
              </CommandGroup>
            </>
          )}
          <CommandSeparator />
          <CommandGroup heading="Preferences">
            <CommandItem
              onSelect={() => {
                setTheme(resolvedTheme === "dark" ? "light" : "dark");
                setOpen(false);
              }}
            >
              {resolvedTheme === "dark" ? <Sun /> : <Moon />}
              Switch to {resolvedTheme === "dark" ? "light" : "dark"} mode
              <CommandShortcut>Theme</CommandShortcut>
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </>
  );
}
