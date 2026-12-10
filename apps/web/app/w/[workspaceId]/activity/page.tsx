"use client";

import type { AuditLogDTO } from "@ashniva/shared";
import {
  ArrowRightLeft,
  Building2,
  CirclePause,
  CirclePlay,
  FlaskConical,
  History,
  IndianRupee,
  Layers,
  Plug,
  Unplug,
  UserMinus,
  UserPlus,
  UserCog,
  type LucideIcon,
} from "lucide-react";
import { format, isToday, isYesterday, parseISO } from "date-fns";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, ErrorState, LoadingState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { money } from "@/lib/format";
import { useAuditLog } from "@/lib/queries";

const ACTIONS: Record<string, { icon: LucideIcon; text: string; tone?: string }> = {
  "campaign.paused": { icon: CirclePause, text: "paused", tone: "bg-neutral-soft text-muted-foreground" },
  "campaign.activated": { icon: CirclePlay, text: "activated", tone: "bg-success-soft text-success" },
  "campaign.budget_changed": { icon: IndianRupee, text: "changed the budget of" },
  "integration.connected": { icon: Plug, text: "connected", tone: "bg-primary-soft text-primary-ink" },
  "integration.disconnected": { icon: Unplug, text: "disconnected", tone: "bg-destructive-soft text-destructive" },
  "ad_account.assigned": { icon: ArrowRightLeft, text: "assigned ad account" },
  "ad_account.unassigned": { icon: ArrowRightLeft, text: "unassigned ad account" },
  "member.invited": { icon: UserPlus, text: "invited", tone: "bg-primary-soft text-primary-ink" },
  "member.updated": { icon: UserCog, text: "updated access for" },
  "member.removed": { icon: UserMinus, text: "removed", tone: "bg-destructive-soft text-destructive" },
  "member.left": { icon: UserMinus, text: "left the organization" },
  "workspace.created": { icon: Layers, text: "created workspace" },
  "workspace.updated": { icon: Layers, text: "updated workspace" },
  "workspace.archived": { icon: Layers, text: "archived workspace" },
  "workspace.restored": { icon: Layers, text: "restored workspace" },
  "org.updated": { icon: Building2, text: "renamed the organization to" },
  "sample_data.added": { icon: FlaskConical, text: "loaded sample data into" },
  "sample_data.removed": { icon: FlaskConical, text: "removed sample data from" },
  "campaign.created": { icon: History, text: "created campaign" },
  "creative.uploaded": { icon: History, text: "uploaded creative" },
  "creative.deleted": { icon: History, text: "deleted creative" },
  "leads.exported": { icon: History, text: "exported leads from" },
  "lead.status_changed": { icon: History, text: "changed the status of lead" },
  "lead_source.created": { icon: History, text: "created the CRM connection" },
  "lead_source.revoked": { icon: History, text: "removed the CRM connection" },
  "lead.note_changed": { icon: History, text: "edited the note on lead" },
  "lead.value_changed": { icon: History, text: "changed the value of lead" },
  "conversions.created": { icon: History, text: "set up the Conversions API for" },
  "conversions.updated": { icon: History, text: "changed Conversions API settings for" },
  "conversions.enabled": { icon: History, text: "turned on sending conversions to" },
  "conversions.disabled": { icon: History, text: "turned off sending conversions to" },
  "admin.account_created": { icon: History, text: "created an account for" },
  "admin.ai_tokens_adjusted": { icon: History, text: "adjusted AI tokens for" },
  "admin.org_updated": { icon: History, text: "changed the plan or status of" },
  "ai_tokens.purchased": { icon: History, text: "bought AI tokens for" },
  "alert_webhook.created": { icon: History, text: "added the alert channel" },
  "alert_webhook.deleted": { icon: History, text: "removed the alert channel" },
  "api_key.created": { icon: History, text: "created the API key" },
  "api_key.revoked": { icon: History, text: "revoked the API key" },
  "billing.cancelled": { icon: History, text: "cancelled the subscription of" },
  "billing.subscribed": { icon: History, text: "subscribed" },
  "branding.logo_removed": { icon: History, text: "removed the logo of" },
  "branding.logo_updated": { icon: History, text: "changed the logo of" },
  "branding.updated": { icon: History, text: "updated the branding of" },
  "member.invite_revoked": { icon: History, text: "cancelled the invite for" },
  "org.operator_access_granted": { icon: History, text: "granted operator access to" },
  "org.ownership_transferred": { icon: History, text: "made the owner" },
  "workspace.anomaly_settings_updated": { icon: History, text: "changed anomaly alerts for" },
  "workspace.digest_settings_updated": { icon: History, text: "changed the digest for" },
  "workspace.profit_margin_updated": { icon: History, text: "changed the profit margin of" },
  "rule.created": { icon: History, text: "created rule" },
  "rule.updated": { icon: History, text: "updated rule" },
  "rule.deleted": { icon: History, text: "deleted rule" },
  "rule.enabled": { icon: History, text: "turned on rule" },
  "rule.disabled": { icon: History, text: "turned off rule" },
  "rule_suggestion.approved": { icon: History, text: "approved a suggested change to" },
  "report.created": { icon: History, text: "created report" },
  "report.deleted": { icon: History, text: "deleted report" },
  "report.scheduled": { icon: History, text: "scheduled report" },
  "report.unscheduled": { icon: History, text: "unscheduled report" },
  "report.shared": { icon: History, text: "shared report" },
  "ad_account.budget_set": { icon: History, text: "set a budget for" },
  "ad_account.budget_removed": { icon: History, text: "removed the budget of" },
  "ad_account.spend_limit_changed": { icon: History, text: "changed the spending limit of" },
};

function dayLabel(iso: string) {
  const d = parseISO(iso);
  if (isToday(d)) return "Today";
  if (isYesterday(d)) return "Yesterday";
  return format(d, "EEEE, d MMMM yyyy");
}

function describeChange(a: AuditLogDTO, currency: string) {
  const budget = a.changes?.dailyBudget;
  if (budget) {
    const fmt = (v: unknown) => (typeof v === "number" ? money(v, typeof a.changes?.currency?.to === "string" ? a.changes.currency.to : currency) : "—");
    return `from ${fmt(budget.from)} to ${fmt(budget.to)}`;
  }
  const role = a.changes?.role;
  if (role) return `role ${String(role.from).toLowerCase()} → ${String(role.to).toLowerCase()}`;
  return null;
}

export default function ActivityPage() {
  const { org, workspace, can } = useWorkspace();
  const log = useAuditLog(org.id);

  if (!can("audit:view")) {
    return (
      <Card>
        <EmptyState icon={History} title="Activity log is limited to admins" description="Ask an owner or admin if you need to review changes." />
      </Card>
    );
  }

  const items = log.data?.pages.flatMap((p) => p.items) ?? [];
  const groups = items.reduce<{ day: string; items: AuditLogDTO[] }[]>((acc, item) => {
    const day = dayLabel(item.createdAt);
    const last = acc.at(-1);
    if (last?.day === day) last.items.push(item);
    else acc.push({ day, items: [item] });
    return acc;
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader title="Activity log" description="Every change made in your organization: who did it, and when." />
      {log.isError ? (
        <Card><ErrorState message={log.error.message} onRetry={() => log.refetch()} /></Card>
      ) : !log.data ? (
        <Card className="gap-0 p-0"><LoadingState variant="table" rows={6} label="Loading activity" /></Card>
      ) : items.length === 0 ? (
        <Card><EmptyState icon={History} title="Nothing here yet" description="Campaign changes, new integrations and team updates will show up here." /></Card>
      ) : (
        <div className="space-y-6">
          {groups.map((g, gi) => (
            <section key={g.day} className="space-y-2.5 animate-rise" style={{ "--i": Math.min(gi + 1, 6) } as React.CSSProperties}>
              <h2 className="flex items-center gap-2 text-[0.8125rem] font-bold text-muted-foreground">
                <span aria-hidden className="size-1.5 rounded-full bg-primary" />
                {g.day}
              </h2>
              <Card className="gap-0 overflow-hidden py-0">
                <ol className="divide-y">
                  {g.items.map((a) => {
                    const meta = ACTIONS[a.action] ?? { icon: History, text: a.action };
                    const change = describeChange(a, workspace.currency);
                    return (
                      <li key={a.id} className="flex items-start gap-3 px-5 py-3 transition-colors duration-150 hover:bg-[color-mix(in_oklch,var(--primary-soft)_35%,var(--card))]">
                        <span className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[10px] ${meta.tone ?? "bg-sky-soft text-sky-ink"}`}>
                          <meta.icon className="size-4" aria-hidden />
                        </span>
                        <div className="min-w-0 flex-1 text-sm leading-relaxed [overflow-wrap:anywhere]">
                          <span className="font-semibold">{a.actor?.name ?? "System"}</span>{" "}
                          <span className="text-muted-foreground">{meta.text}</span>{" "}
                          {a.entityName && <span className="font-semibold">{a.entityName}</span>}
                          {change && <span className="text-muted-foreground"> · {change}</span>}
                        </div>
                        <time className="mt-0.5 shrink-0 rounded-full bg-sunken px-2 py-0.5 text-xs font-medium text-muted-foreground tabular" dateTime={a.createdAt}>
                          {format(parseISO(a.createdAt), "h:mm a")}
                        </time>
                      </li>
                    );
                  })}
                </ol>
              </Card>
            </section>
          ))}
          {log.hasNextPage && (
            <div className="flex justify-center">
              <Button variant="outline" onClick={() => log.fetchNextPage()} loading={log.isFetchingNextPage}>
                Load more
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
