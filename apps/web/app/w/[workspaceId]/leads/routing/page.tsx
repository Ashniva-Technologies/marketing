"use client";

import {
  DEFAULT_LEAD_SETTINGS,
  ROUTING_FIELDS,
  ROUTING_FIELD_LABELS,
  type LeadSettingsDTO,
  type RoutingCondition,
  type RoutingField,
  type RoutingMemberDTO,
  type RoutingRuleDTO,
  type WhatsAppAccountDTO,
  type WhatsAppNumberDTO,
} from "@ashniva/shared";
import { ArrowDown, ArrowLeft, ArrowUp, Copy, Plus, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app/page-header";
import { ErrorState, LoadingState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/api";
import { useLeadRouting, useLeadRoutingMutations, useWhatsAppAccountMutations, useWhatsAppAccounts } from "@/lib/lead-automation-queries";
import { useAlertWebhooks, useCampaigns } from "@/lib/queries";
import { cn } from "@/lib/utils";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const fieldCls = "h-9 rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-4 focus-visible:ring-ring/25";
const fail = (what: string) => (err: unknown) => toast.error(`Couldn't ${what}`, { description: errorMessage(err) });

function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex items-start justify-between gap-4 py-2.5">
      <span>
        <span className="block text-sm font-semibold">{label}</span>
        {hint && <span className="block text-[0.8125rem] text-muted-foreground">{hint}</span>}
      </span>
      <Switch checked={checked} onCheckedChange={onChange} disabled={disabled} aria-label={label} />
    </label>
  );
}

export default function LeadRoutingPage() {
  const { workspace, can } = useWorkspace();
  const routing = useLeadRouting(workspace.id);
  const canManage = can("leads:manage");

  return (
    <div className="space-y-6">
      <PageHeader title="Routing and speed to lead" description="Who gets each new lead, how fast they must call, the instant reply, and how spam is handled.">
        <Button asChild variant="ghost" size="sm" className="-ml-2.5 w-fit text-muted-foreground hover:text-foreground">
          <Link href={`/w/${workspace.id}/leads`}><ArrowLeft /> Leads</Link>
        </Button>
      </PageHeader>
      {routing.isError ? (
        <Card><ErrorState message="Couldn't load routing." onRetry={() => routing.refetch()} /></Card>
      ) : !routing.data ? (
        <Card><LoadingState variant="table" rows={5} /></Card>
      ) : (
        <>
          <Settings key={JSON.stringify(routing.data.settings)} settings={routing.data.settings} members={routing.data.members} whatsappConnected={routing.data.whatsappConnected} numbers={routing.data.whatsappNumbers ?? []} canManage={canManage} />
          <Rules rules={routing.data.rules} members={routing.data.members} numbers={routing.data.whatsappNumbers ?? []} canManage={canManage} enabled={routing.data.settings.routingEnabled} />
          <Members members={routing.data.members} timezone={routing.data.timezone} canManage={canManage} />
          <WhatsAppSetup />
        </>
      )}
    </div>
  );
}

function Settings({ settings, members, whatsappConnected, numbers, canManage }: { settings: LeadSettingsDTO; members: RoutingMemberDTO[]; whatsappConnected: boolean; numbers: WhatsAppNumberDTO[]; canManage: boolean }) {
  const { workspace } = useWorkspace();
  const m = useLeadRoutingMutations(workspace.id);
  const [s, setS] = useState<LeadSettingsDTO>({ ...DEFAULT_LEAD_SETTINGS, ...settings });
  const [steps, setSteps] = useState(settings.slaMinutes.join(", "));
  const set = (patch: Partial<LeadSettingsDTO>) => setS((v) => ({ ...v, ...patch }));
  const save = () => {
    const slaMinutes = steps.split(/[,\s]+/).filter(Boolean).map(Number);
    if (slaMinutes.some((n) => !Number.isInteger(n) || n < 1)) return toast.error("SLA steps are whole minutes, like 5, 15, 60.");
    m.settings.mutate({ ...s, slaMinutes }, { onSuccess: () => toast.success("Saved"), onError: fail("save the settings") });
  };
  const dirty = JSON.stringify({ ...s, slaMinutes: steps }) !== JSON.stringify({ ...settings, slaMinutes: settings.slaMinutes.join(", ") });

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <SectionCard rise title="Routing, SLA and spam" description="Applies to new leads from every source: platform sync, webhooks, site forms and calls.">
        <div className="divide-y">
          <Toggle label="Assign new leads automatically" hint="Rules below run top to bottom; members take turns." checked={s.routingEnabled} onChange={(v) => set({ routingEnabled: v })} disabled={!canManage} />
          <Toggle label="SLA alerts" hint="Alert the owner when a lead waits past the first step, then managers at the next steps." checked={s.slaEnabled} onChange={(v) => set({ slaEnabled: v })} disabled={!canManage} />
          <div className="grid gap-1.5 py-2.5">
            <label className="text-sm font-semibold" htmlFor="sla-steps">SLA steps (minutes)</label>
            <Input id="sla-steps" value={steps} onChange={(e) => setSteps(e.target.value)} disabled={!canManage} placeholder="5, 15, 60" />
          </div>
          <div className="grid gap-1.5 py-2.5">
            <span className="text-sm font-semibold">Escalate to</span>
            <span className="text-[0.8125rem] text-muted-foreground">Nobody picked = owners, admins and the workspace&apos;s managers.</span>
            <div className="flex flex-wrap gap-1.5">
              {members.map((mem) => {
                const on = s.escalateToUserIds.includes(mem.userId);
                return (
                  <Button key={mem.userId} type="button" size="sm" className="rounded-full" variant={on ? "default" : "outline"} disabled={!canManage} aria-pressed={on}
                    onClick={() => set({ escalateToUserIds: on ? s.escalateToUserIds.filter((x) => x !== mem.userId) : [...s.escalateToUserIds, mem.userId] })}>
                    {mem.name}
                  </Button>
                );
              })}
            </div>
          </div>
          <div className="grid gap-1.5 py-2.5">
            <label className="text-sm font-semibold" htmlFor="dup-hours">Repeat window (hours)</label>
            <span className="text-[0.8125rem] text-muted-foreground">The same phone, email or IP address sent again within this time counts against the lead.</span>
            <Input id="dup-hours" type="number" min={1} max={720} value={s.duplicateWindowHours} onChange={(e) => set({ duplicateWindowHours: Number(e.target.value) })} disabled={!canManage} className="w-32" />
          </div>
          <Toggle
            label="Sales and operation statuses"
            hint="Off: leads move through New, Contacted, Qualified, Won and Lost. On: the 12 sales and 15 operation statuses, a required lost reason, service status and a status history. Turned on by itself when the Carelix CRM is connected."
            checked={s.statusModel === "SALES_OPS"}
            onChange={(v) => set({ statusModel: v ? "SALES_OPS" : "SIMPLE" })}
            disabled={!canManage}
          />
          <Toggle label="Tell Meta about spam" hint="Off: spam is never sent as a conversion. On: it goes as a Lost (bad lead) signal so Meta finds fewer like it." checked={s.spamSignal} onChange={(v) => set({ spamSignal: v })} disabled={!canManage} />
        </div>
      </SectionCard>

      <SectionCard rise title="Instant reply" description="Sent once, right when a new valid lead arrives. Not sent to spam, or to someone who said no to WhatsApp on the form.">
        <div className="divide-y">
          <Toggle label="WhatsApp template" hint={whatsappConnected ? "An approved template from WhatsApp Manager." : "Connect WhatsApp below first."} checked={s.whatsappAutoReply} onChange={(v) => set({ whatsappAutoReply: v })} disabled={!canManage || (!whatsappConnected && !s.whatsappAutoReply)} />
          {s.whatsappAutoReply && (
            <div className="grid gap-2.5 py-2.5">
              <div className="grid grid-cols-[1fr_120px] gap-2">
                <Input aria-label="Template name" placeholder="lead_welcome" value={s.whatsappTemplate ?? ""} onChange={(e) => set({ whatsappTemplate: e.target.value || null })} disabled={!canManage} />
                <Input aria-label="Template language" placeholder="en" value={s.whatsappLanguage} onChange={(e) => set({ whatsappLanguage: e.target.value })} disabled={!canManage} />
              </div>
              <Toggle label="Fill {{1}} with the first name" checked={s.whatsappTemplateName} onChange={(v) => set({ whatsappTemplateName: v })} disabled={!canManage} />
              <Toggle label="Only with a yes on the form" hint="Send only when the form has a WhatsApp consent question answered yes." checked={s.whatsappRequireConsent} onChange={(v) => set({ whatsappRequireConsent: v })} disabled={!canManage} />
              {numbers.length > 1 && <CampaignNumbers value={s.whatsappCampaignNumbers} numbers={numbers} onChange={(v) => set({ whatsappCampaignNumbers: v })} disabled={!canManage} />}
            </div>
          )}
          <Toggle label="Email" hint="From your workspace name; {{name}} becomes the first name." checked={s.emailAutoReply} onChange={(v) => set({ emailAutoReply: v })} disabled={!canManage} />
          {s.emailAutoReply && (
            <div className="grid gap-2 py-2.5">
              <Input aria-label="Email subject" placeholder="Thanks {{name}}, we got your request" value={s.emailSubject ?? ""} onChange={(e) => set({ emailSubject: e.target.value || null })} disabled={!canManage} />
              <Textarea aria-label="Email message" rows={4} placeholder="Our team will call you within 15 minutes." value={s.emailBody ?? ""} onChange={(e) => set({ emailBody: e.target.value || null })} disabled={!canManage} />
            </div>
          )}
        </div>
        {canManage && (
          <div className="mt-4 flex justify-end">
            <Button onClick={save} disabled={!dirty || m.settings.isPending}>{m.settings.isPending ? "Saving…" : "Save settings"}</Button>
          </div>
        )}
      </SectionCard>
    </div>
  );
}

/** Which number instant replies use for a campaign's leads (a routing rule's number wins; else the default). */
function CampaignNumbers({ value, numbers, onChange, disabled }: { value: LeadSettingsDTO["whatsappCampaignNumbers"]; numbers: WhatsAppNumberDTO[]; onChange: (v: LeadSettingsDTO["whatsappCampaignNumbers"]) => void; disabled: boolean }) {
  const { workspace } = useWorkspace();
  const campaigns = useCampaigns(workspace.id, {});
  const all = campaigns.data?.campaigns ?? [];
  const free = all.filter((c) => !value.some((v) => v.campaignId === c.id));
  const name = (id: string) => all.find((c) => c.id === id)?.name ?? "Campaign";
  return (
    <div className="grid gap-1.5 py-2.5">
      <span className="text-sm font-semibold">Number per campaign</span>
      <span className="text-[0.8125rem] text-muted-foreground">A routing rule&apos;s number comes first; leads of other campaigns get the default number.</span>
      {value.map((v, i) => (
        <div key={v.campaignId} className="flex flex-wrap items-center gap-2 text-[0.8125rem]">
          <span className="min-w-0 flex-1 truncate">{name(v.campaignId)}</span>
          <select aria-label={`Number for ${name(v.campaignId)}`} className={fieldCls} value={v.accountId} disabled={disabled} onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, accountId: e.target.value } : x)))}>
            {numbers.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
          </select>
          <Button size="icon-sm" variant="ghost" aria-label={`Remove ${name(v.campaignId)}`} disabled={disabled} onClick={() => onChange(value.filter((_, j) => j !== i))}><X /></Button>
        </div>
      ))}
      {!disabled && free.length > 0 && (
        <select aria-label="Add a campaign" className={fieldCls} value="" onChange={(e) => e.target.value && onChange([...value, { campaignId: e.target.value, accountId: numbers.find((n) => !n.isDefault)?.id ?? numbers[0]!.id }])}>
          <option value="">Add a campaign…</option>
          {free.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      )}
    </div>
  );
}

function describe(c: RoutingCondition) {
  const field = c.field === "field" ? `"${c.key}"` : ROUTING_FIELD_LABELS[c.field].split(" (")[0]!.toLowerCase();
  return `${field} ${c.op === "equals" ? "is" : "contains"} "${c.value}"`;
}

function Rules({ rules, members, numbers, canManage, enabled }: { rules: RoutingRuleDTO[]; members: RoutingMemberDTO[]; numbers: WhatsAppNumberDTO[]; canManage: boolean; enabled: boolean }) {
  const { workspace } = useWorkspace();
  const m = useLeadRoutingMutations(workspace.id);
  const [adding, setAdding] = useState(false);
  const name = (id: string) => members.find((x) => x.userId === id)?.name ?? "Former member";
  const move = (i: number, d: -1 | 1) => {
    const ids = rules.map((r) => r.id);
    [ids[i], ids[i + d]] = [ids[i + d]!, ids[i]!];
    m.order.mutate(ids, { onError: fail("reorder the rules") });
  };

  return (
    <SectionCard
      rise
      flush
      title="Routing rules"
      description={enabled ? "The first rule that matches a lead picks its owner, in turn among its members. A rule with no conditions catches everything." : "Turn on automatic assignment above for these to run."}
      action={canManage && !adding && <Button size="sm" onClick={() => setAdding(true)}><Plus /> Add rule</Button>}
    >
      {adding && <RuleForm members={members} numbers={numbers} onDone={() => setAdding(false)} />}
      {rules.length === 0 && !adding ? (
        <p className="px-5 pb-5 text-sm text-muted-foreground">No rules yet. Add one rule with every member and no conditions for simple round-robin.</p>
      ) : (
        <ol className="divide-y border-t">
          {rules.map((r, i) => (
            <li key={r.id} className={cn("flex flex-wrap items-center gap-3 px-5 py-3", !r.enabled && "opacity-60")}>
              <span className="w-6 text-sm font-bold text-muted-foreground tabular-nums">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{r.name}</div>
                <div className="text-[0.8125rem] text-muted-foreground">
                  {r.conditions.length ? r.conditions.map(describe).join(" and ") : "Every lead"} → {r.userIds.map(name).join(", ")}
                </div>
                {numbers.length > 1 && (
                  <label className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                    Instant reply from
                    <select aria-label={`WhatsApp number for ${r.name}`} className={cn(fieldCls, "h-7 text-xs")} value={r.whatsappAccountId ?? ""} disabled={!canManage}
                      onChange={(e) => m.updateRule.mutate({ id: r.id, whatsappAccountId: e.target.value || null }, { onError: fail("change the rule") })}>
                      <option value="">Campaign&apos;s or default number</option>
                      {numbers.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
                    </select>
                  </label>
                )}
              </div>
              {canManage && (
                <div className="flex items-center gap-1">
                  <Switch size="sm" checked={r.enabled} aria-label={`Rule ${r.name} on`} onCheckedChange={(v) => m.updateRule.mutate({ id: r.id, enabled: v }, { onError: fail("change the rule") })} />
                  <Button size="icon-sm" variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp /></Button>
                  <Button size="icon-sm" variant="ghost" aria-label="Move down" disabled={i === rules.length - 1} onClick={() => move(i, 1)}><ArrowDown /></Button>
                  <Button size="icon-sm" variant="ghost" aria-label={`Delete rule ${r.name}`} onClick={() => m.removeRule.mutate(r.id, { onSuccess: () => toast.success("Rule deleted"), onError: fail("delete the rule") })}><Trash2 /></Button>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
    </SectionCard>
  );
}

function RuleForm({ members, numbers, onDone }: { members: RoutingMemberDTO[]; numbers: WhatsAppNumberDTO[]; onDone: () => void }) {
  const { workspace } = useWorkspace();
  const m = useLeadRoutingMutations(workspace.id);
  const [name, setName] = useState("");
  const [conditions, setConditions] = useState<RoutingCondition[]>([]);
  const [userIds, setUserIds] = useState<string[]>([]);
  const [number, setNumber] = useState("");
  const patch = (i: number, p: Partial<RoutingCondition>) => setConditions((cs) => cs.map((c, j) => (j === i ? { ...c, ...p } : c)));
  const submit = () =>
    m.addRule.mutate({ name, conditions, userIds, whatsappAccountId: number || null }, { onSuccess: () => { toast.success("Rule added"); onDone(); }, onError: fail("add the rule") });

  return (
    <div className="mx-5 mb-4 space-y-3 rounded-xl border bg-sunken/50 p-4">
      <Input aria-label="Rule name" placeholder="Rule name, e.g. Pune campaigns" value={name} onChange={(e) => setName(e.target.value)} />
      <div className="space-y-2">
        <div className="text-[0.8125rem] font-semibold text-muted-foreground">When the lead&apos;s… (all must match)</div>
        {conditions.map((c, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <select aria-label="Field" className={fieldCls} value={c.field} onChange={(e) => patch(i, { field: e.target.value as RoutingField })}>
              {ROUTING_FIELDS.map((f) => <option key={f} value={f}>{ROUTING_FIELD_LABELS[f]}</option>)}
            </select>
            {c.field === "field" && <Input aria-label="Form question" placeholder="Question key, e.g. city" className="w-44" value={c.key ?? ""} onChange={(e) => patch(i, { key: e.target.value })} />}
            <select aria-label="Match" className={fieldCls} value={c.op} onChange={(e) => patch(i, { op: e.target.value as RoutingCondition["op"] })}>
              <option value="contains">contains</option>
              <option value="equals">is</option>
            </select>
            <Input aria-label="Value" placeholder={c.field === "platform" ? "META" : "Value"} className="w-48" value={c.value} onChange={(e) => patch(i, { value: e.target.value })} />
            <Button size="icon-sm" variant="ghost" aria-label="Remove condition" onClick={() => setConditions((cs) => cs.filter((_, j) => j !== i))}><X /></Button>
          </div>
        ))}
        <Button size="sm" variant="outline" onClick={() => setConditions((cs) => [...cs, { field: "campaign", op: "contains", value: "" }])}><Plus /> Condition</Button>
      </div>
      <div className="space-y-2">
        <div className="text-[0.8125rem] font-semibold text-muted-foreground">…goes to (in turn)</div>
        <div className="flex flex-wrap gap-1.5">
          {members.map((mem) => {
            const on = userIds.includes(mem.userId);
            return (
              <Button key={mem.userId} size="sm" className="rounded-full" variant={on ? "default" : "outline"} aria-pressed={on} onClick={() => setUserIds((ids) => (on ? ids.filter((x) => x !== mem.userId) : [...ids, mem.userId]))}>
                {mem.name}
              </Button>
            );
          })}
        </div>
      </div>
      {numbers.length > 1 && (
        <label className="flex flex-wrap items-center gap-2 text-[0.8125rem] font-semibold text-muted-foreground">
          Instant WhatsApp reply from
          <select aria-label="WhatsApp number" className={fieldCls} value={number} onChange={(e) => setNumber(e.target.value)}>
            <option value="">Campaign&apos;s or default number</option>
            {numbers.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
          </select>
        </label>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onDone}>Cancel</Button>
        <Button onClick={submit} disabled={!name.trim() || !userIds.length || m.addRule.isPending}>Add rule</Button>
      </div>
    </div>
  );
}

function Members({ members, timezone, canManage }: { members: RoutingMemberDTO[]; timezone: string; canManage: boolean }) {
  return (
    <SectionCard rise flush title="Members" description={`Who can take leads. Away members, members at their cap and members off shift are skipped. Hours are in ${timezone}.`}>
      <div className="divide-y border-t">
        {members.map((mem) => <MemberRow key={`${mem.userId}-${JSON.stringify(mem)}`} member={mem} canManage={canManage} />)}
      </div>
    </SectionCard>
  );
}

function MemberRow({ member, canManage }: { member: RoutingMemberDTO; canManage: boolean }) {
  const { workspace } = useWorkspace();
  const m = useLeadRoutingMutations(workspace.id);
  const [cap, setCap] = useState(member.maxOpenLeads?.toString() ?? "");
  const [hours, setHours] = useState(member.workingHours);
  const save = (patch: Partial<{ away: boolean; maxOpenLeads: number | null; workingHours: typeof hours }>) =>
    m.member.mutate({ userId: member.userId, away: member.away, maxOpenLeads: member.maxOpenLeads, workingHours: member.workingHours, ...patch }, { onSuccess: () => toast.success("Saved"), onError: fail("save the member") });

  return (
    <div className="grid gap-3 px-5 py-3.5 lg:grid-cols-[minmax(0,1fr)_auto_auto_minmax(0,1.6fr)] lg:items-center">
      <div className="min-w-0">
        <div className="flex items-center gap-2 font-semibold">{member.name}{member.away && <Badge variant="secondary">Away</Badge>}</div>
        <div className="text-[0.8125rem] text-muted-foreground">{member.openLeads} open lead{member.openLeads === 1 ? "" : "s"} · {member.role.toLowerCase()}</div>
      </div>
      <label className="flex items-center gap-2 text-[0.8125rem]">
        <Switch size="sm" checked={!member.away} disabled={!canManage} onCheckedChange={(v) => save({ away: !v })} aria-label={`${member.name} takes leads`} /> Takes leads
      </label>
      <label className="flex items-center gap-2 text-[0.8125rem]">
        Cap
        <Input className="h-8 w-20" type="number" min={1} placeholder="None" value={cap} disabled={!canManage} onChange={(e) => setCap(e.target.value)}
          onBlur={() => { const v = cap ? Number(cap) : null; if (v !== member.maxOpenLeads) save({ maxOpenLeads: v }); }} aria-label={`${member.name} open lead cap`} />
      </label>
      <div className="flex flex-wrap items-center gap-1.5 text-[0.8125rem]">
        {hours ? (
          <>
            {DAYS.map((d, i) => {
              const on = hours.days.includes(i + 1);
              return (
                <button key={d} type="button" disabled={!canManage} aria-pressed={on} className={cn("h-7 cursor-pointer rounded-full border px-2 text-xs font-semibold", on ? "border-foreground bg-foreground text-background" : "bg-card text-muted-foreground")}
                  onClick={() => setHours({ ...hours, days: on ? hours.days.filter((x) => x !== i + 1) : [...hours.days, i + 1].sort() })}>{d}</button>
              );
            })}
            <input type="time" aria-label="Start" className={cn(fieldCls, "h-8")} value={hours.start} disabled={!canManage} onChange={(e) => setHours({ ...hours, start: e.target.value })} />
            <span>to</span>
            <input type="time" aria-label="End" className={cn(fieldCls, "h-8")} value={hours.end} disabled={!canManage} onChange={(e) => setHours({ ...hours, end: e.target.value })} />
            {canManage && (
              <>
                <Button size="sm" variant="outline" disabled={JSON.stringify(hours) === JSON.stringify(member.workingHours)} onClick={() => save({ workingHours: hours })}>Save hours</Button>
                <Button size="sm" variant="ghost" onClick={() => { setHours(null); save({ workingHours: null }); }}>Any time</Button>
              </>
            )}
          </>
        ) : (
          <>
            <span className="text-muted-foreground">Any time</span>
            {canManage && <Button size="sm" variant="outline" onClick={() => setHours({ days: [1, 2, 3, 4, 5, 6], start: "09:30", end: "18:30" })}>Set working hours</Button>}
          </>
        )}
      </div>
    </div>
  );
}

function WhatsAppSetup() {
  const { workspace, org, can } = useWorkspace();
  const accounts = useWhatsAppAccounts(workspace.id);
  const m = useWhatsAppAccountMutations(workspace.id);
  const canConnect = can("integrations:manage");
  const channels = useAlertWebhooks(org.id, canConnect);
  const waChannels = (channels.data ?? []).filter((c) => c.kind === "WHATSAPP");
  const empty = { phoneNumberId: "", accessToken: "", appSecret: "", fromChannelId: "", label: "" };
  const [form, setForm] = useState(empty);
  const [adding, setAdding] = useState(false);
  const [shown, setShown] = useState<WhatsAppAccountDTO | null>(null);
  const list = accounts.data;
  const clean = <T extends Record<string, string>>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v.trim())) as Partial<T>;

  const connect = () =>
    m.add.mutate(clean(form), {
      onSuccess: (r) => {
        setShown(r);
        setForm(empty);
        setAdding(false);
        toast.success("WhatsApp number connected");
      },
      onError: fail("connect WhatsApp"),
    });
  const showForm = !!list && (list.length === 0 || adding);

  return (
    <SectionCard
      rise
      title="WhatsApp Business numbers"
      description="For the inbox, instant replies and click-to-WhatsApp ad leads (Meta's WhatsApp Cloud API). Chats stay on the number they came in on; the default number sends instant replies unless a rule or campaign picks another."
      action={canConnect && !!list?.length && !adding && <Button size="sm" variant="outline" onClick={() => setAdding(true)}><Plus /> Add a number</Button>}
    >
      {!list ? (
        <LoadingState variant="table" rows={2} />
      ) : (
        <div className="space-y-4 text-sm">
          {list.map((a) => <NumberRow key={a.id} account={a} canConnect={canConnect} several={list.length > 1} onWebhook={setShown} />)}
          {shown?.webhookPath && <WebhookDetails account={shown} />}
          {showForm && (canConnect ? (
            <div className="space-y-2.5 rounded-xl border bg-sunken/50 p-4">
              <div className="font-semibold">{list.length ? "Connect another number" : "Connect a number"}</div>
              {waChannels.length > 0 && (
                <select aria-label="Use a WhatsApp alert channel" className={fieldCls} value={form.fromChannelId} onChange={(e) => setForm({ ...form, fromChannelId: e.target.value })}>
                  <option value="">Enter the number by hand</option>
                  {waChannels.map((c) => <option key={c.id} value={c.id}>Use the alert channel “{c.name}”</option>)}
                </select>
              )}
              <div className="grid gap-2 sm:grid-cols-2">
                <Input aria-label="Name for the number" placeholder="Name, e.g. Sales (optional)" maxLength={40} value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} />
                {!form.fromChannelId && <Input aria-label="Phone number ID" placeholder="Phone number ID" value={form.phoneNumberId} onChange={(e) => setForm({ ...form, phoneNumberId: e.target.value })} />}
                {!form.fromChannelId && <Input aria-label="Access token" type="password" autoComplete="off" placeholder="Permanent access token" value={form.accessToken} onChange={(e) => setForm({ ...form, accessToken: e.target.value })} />}
                <Input aria-label="App secret" type="password" autoComplete="off" placeholder="Meta app secret (checks webhook signatures)" value={form.appSecret} onChange={(e) => setForm({ ...form, appSecret: e.target.value })} />
              </div>
              <p className="text-[0.8125rem] text-muted-foreground">To show template text in chats, the token also needs whatsapp_business_management.</p>
              <div className="flex justify-end gap-2">
                {list.length > 0 && <Button variant="ghost" onClick={() => { setAdding(false); setForm(empty); }}>Cancel</Button>}
                <Button disabled={m.add.isPending || !form.appSecret || (!form.fromChannelId && (!form.phoneNumberId || !form.accessToken))} onClick={connect}>Connect WhatsApp</Button>
              </div>
            </div>
          ) : (
            <p className="text-muted-foreground">An owner or admin connects numbers.</p>
          ))}
        </div>
      )}
    </SectionCard>
  );
}

/** The callback URL and verify token, shown once after a number is connected or its webhook address renewed. */
function WebhookDetails({ account }: { account: WhatsAppAccountDTO }) {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const copy = (v: string) => void navigator.clipboard.writeText(v).then(() => toast.success("Copied"));
  return (
    <div className="space-y-2 rounded-xl border border-warning/30 bg-warning-soft p-4">
      <div className="font-semibold">Paste these in your Meta app → WhatsApp → Configuration → Webhook. They are shown only once.</div>
      {[["Callback URL", `${origin}${account.webhookPath}`], ["Verify token", account.verifyToken ?? ""]].map(([label, v]) => (
        <div key={label} className="flex items-center gap-2">
          <span className="w-28 shrink-0 text-[0.8125rem] text-muted-foreground">{label}</span>
          <code className="min-w-0 flex-1 truncate rounded bg-card px-2 py-1 text-xs">{v}</code>
          <Button size="icon-sm" variant="ghost" aria-label={`Copy ${label}`} onClick={() => copy(v!)}><Copy /></Button>
        </div>
      ))}
      <div className="text-[0.8125rem] text-muted-foreground">Then subscribe the app to the &quot;messages&quot; field. One Meta app has one callback: numbers of the same app can share any of this workspace&apos;s addresses.</div>
    </div>
  );
}

function NumberRow({ account: a, canConnect, several, onWebhook }: { account: WhatsAppAccountDTO; canConnect: boolean; several: boolean; onWebhook: (a: WhatsAppAccountDTO) => void }) {
  const { workspace } = useWorkspace();
  const m = useWhatsAppAccountMutations(workspace.id);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ label: a.label ?? "", phoneNumberId: "", accessToken: "", appSecret: "" });
  const id = a.id!;
  const title = a.label || a.displayPhone || a.phoneNumberId;
  const changes = Object.fromEntries(Object.entries(form).filter(([k, v]) => (k === "label" ? v.trim() !== (a.label ?? "") : v.trim())));

  return (
    <div className="space-y-2 rounded-xl border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{title}</span>
        {a.label && a.displayPhone && <span className="text-[0.8125rem] text-muted-foreground">{a.displayPhone}</span>}
        {several && a.isDefault && <Badge variant="secondary">Default</Badge>}
        <Badge variant={a.lastError ? "warning" : "success"} dot>{a.lastError ? "Needs attention" : "Connected"}</Badge>
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[0.8125rem]">
        <dt className="text-muted-foreground">Phone number ID</dt><dd>{a.phoneNumberId}</dd>
        <dt className="text-muted-foreground">Business account</dt><dd>{a.wabaId ?? "Learned from the first webhook"}</dd>
        <dt className="text-muted-foreground">Last webhook</dt><dd>{a.lastWebhookAt ? new Date(a.lastWebhookAt).toLocaleString("en-IN") : "None yet"}</dd>
        {a.lastError && (<><dt className="text-muted-foreground">Last error</dt><dd className="text-warning">{a.lastError}</dd></>)}
      </dl>
      {canConnect && editing && (
        <div className="grid gap-2 sm:grid-cols-2">
          <Input aria-label="Name for the number" placeholder="Name, e.g. Sales" maxLength={40} value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} />
          <Input aria-label="Phone number ID" placeholder="Phone number ID (keep current)" value={form.phoneNumberId} onChange={(e) => setForm({ ...form, phoneNumberId: e.target.value })} />
          <Input aria-label="Access token" type="password" autoComplete="off" placeholder="Access token (keep current)" value={form.accessToken} onChange={(e) => setForm({ ...form, accessToken: e.target.value })} />
          <Input aria-label="App secret" type="password" autoComplete="off" placeholder="App secret (keep current)" value={form.appSecret} onChange={(e) => setForm({ ...form, appSecret: e.target.value })} />
        </div>
      )}
      {canConnect && (
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={() => m.disconnect.mutate(id, { onSuccess: () => toast.success("WhatsApp number disconnected"), onError: fail("disconnect") })}>Disconnect</Button>
          {several && !a.isDefault && <Button variant="outline" size="sm" disabled={m.update.isPending} onClick={() => m.update.mutate({ id, isDefault: true }, { onSuccess: () => toast.success("Default number changed"), onError: fail("change the default") })}>Make default</Button>}
          <Button variant="outline" size="sm" disabled={m.update.isPending} onClick={() => m.update.mutate({ id, rotateWebhook: true }, { onSuccess: onWebhook, onError: fail("renew the webhook address") })}>New webhook address</Button>
          {editing ? (
            <Button size="sm" disabled={m.update.isPending || !Object.keys(changes).length}
              onClick={() => m.update.mutate({ id, ...changes, ...(changes.label !== undefined ? { label: form.label.trim() || null } : {}) }, { onSuccess: () => { setEditing(false); toast.success("WhatsApp saved"); }, onError: fail("save WhatsApp") })}>Save</Button>
          ) : (
            <Button size="sm" variant="outline" onClick={() => setEditing(true)}>Edit</Button>
          )}
        </div>
      )}
    </div>
  );
}
