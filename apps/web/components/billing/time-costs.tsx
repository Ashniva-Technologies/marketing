"use client";

import { COST_CATEGORIES, COST_CATEGORY_LABELS, monthLabel, type CostCategory } from "@ashniva/shared";
import { Clock, Trash2, Wrench } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "@/components/app/states";
import { FormField } from "@/components/form-field";
import { NativeSelect } from "@/components/landing/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { monthsAgo, useBillingMutation, useClientCosts, useCostRates, useTimeEntries } from "@/lib/billing-queries";
import { amount, shortDay, todayIso } from "./billing-ui";

/**
 * Hours spent on this client. Everyone who works on campaigns logs their own; owners and admins
 * (`all`) see everyone's hours with what they cost and can log for anyone.
 */
export function TimeLog({ ws, orgId, all, currency }: { ws: string; orgId: string; all: boolean; currency: string }) {
  const [from, setFrom] = useState(monthsAgo(1));
  const to = monthsAgo(0);
  const entries = useTimeEntries(ws, from, to);
  const people = useCostRates(orgId, all);
  const [f, setF] = useState({ userId: "", date: todayIso(), hours: 1, note: "" });
  const add = useBillingMutation(ws, () => api(`/workspaces/${ws}/billing/time-entries`, { method: "POST", body: { ...f, userId: f.userId || null, note: f.note || null } }), {
    success: "Time logged.",
    onSuccess: () => {
      setF((x) => ({ ...x, note: "" }));
      void entries.refetch();
    },
  });
  const remove = useBillingMutation(ws, (id: string) => api(`/workspaces/${ws}/billing/time-entries/${id}`, { method: "DELETE" }), { onSuccess: () => void entries.refetch() });
  const total = (entries.data ?? []).reduce((s, e) => s + e.hours, 0);
  const cost = (entries.data ?? []).reduce((s, e) => s + (e.cost ?? 0), 0);
  return (
    <SectionCard
      rise
      flush
      title="Time"
      description={all ? "Hours the team spent on this client and what they cost." : "Log the hours you spend on this client."}
      action={
        <NativeSelect aria-label="Since" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)}>
          {[0, 1, 2, 5, 11].map((n) => (
            <option key={n} value={monthsAgo(n)}>
              Since {monthLabel(monthsAgo(n))}
            </option>
          ))}
        </NativeSelect>
      }
    >
      <div className="grid gap-3 border-b px-5 pb-4 sm:grid-cols-[1.2fr_1fr_0.7fr_2fr_auto] sm:items-end">
        {all ? (
          <FormField id="t-user" label="Who">
            <NativeSelect id="t-user" value={f.userId} onChange={(e) => setF({ ...f, userId: e.target.value })}>
              <option value="">Me</option>
              {people.data?.map((p) => (
                <option key={p.userId} value={p.userId}>
                  {p.name}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        ) : (
          <span className="hidden sm:block" />
        )}
        <FormField id="t-date" label="Date">
          <Input id="t-date" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        </FormField>
        <FormField id="t-hours" label="Hours">
          <Input id="t-hours" type="number" step="0.25" min="0.25" max="24" value={f.hours} onChange={(e) => setF({ ...f, hours: Number(e.target.value) })} />
        </FormField>
        <FormField id="t-note" label="What for (optional)">
          <Input id="t-note" maxLength={300} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="e.g. Diwali creatives, weekly report" />
        </FormField>
        <Button disabled={add.isPending || !(f.hours > 0)} loading={add.isPending} onClick={() => add.mutate(undefined)}>
          Log
        </Button>
      </div>
      {entries.data?.length === 0 ? (
        <EmptyState icon={Clock} title="No time logged in this period" />
      ) : (
        <>
          <ul className="divide-y">
            {entries.data?.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5 text-sm">
                <span className="w-28 text-muted-foreground">{shortDay(e.date)}</span>
                <span className="w-36 truncate font-semibold">{e.userName}</span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">{e.note}</span>
                <span className="tabular-nums">{e.hours} h</span>
                {e.cost != null && <span className="w-28 text-right tabular-nums">{amount(e.cost, currency)}</span>}
                <Button variant="ghost" size="icon-sm" aria-label="Remove entry" onClick={() => remove.mutate(e.id)}>
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
          <dl className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2 border-t bg-muted/40 px-5 py-4">
            <dt className="text-sm font-semibold text-muted-foreground">Total for this period</dt>
            <dd className="flex items-end gap-8">
              <div className="text-right">
                <div className="text-xs text-muted-foreground">Hours</div>
                <div className="text-2xl font-extrabold tracking-tight tabular-nums">{total} h</div>
              </div>
              {all && (
                <div className="text-right">
                  <div className="text-xs text-muted-foreground">Cost</div>
                  <div className="text-2xl font-extrabold tracking-tight tabular-nums">{amount(cost, currency)}</div>
                </div>
              )}
            </dd>
          </dl>
        </>
      )}
    </SectionCard>
  );
}

export function CostsCard({ ws, currency }: { ws: string; currency: string }) {
  const costs = useClientCosts(ws);
  const [f, setF] = useState({ category: "TOOL" as CostCategory, description: "", amount: 0, month: monthsAgo(0), recurring: false, endMonth: "" });
  const add = useBillingMutation(ws, () => api(`/workspaces/${ws}/billing/costs`, { method: "POST", body: { ...f, endMonth: f.recurring && f.endMonth ? f.endMonth : null } }), {
    success: "Cost added.",
    onSuccess: () => {
      setF((x) => ({ ...x, description: "", amount: 0 }));
      void costs.refetch();
    },
  });
  const remove = useBillingMutation(ws, (id: string) => api(`/workspaces/${ws}/billing/costs/${id}`, { method: "DELETE" }), { onSuccess: () => void costs.refetch() });
  return (
    <SectionCard rise flush title="Other costs" description={`Tools, freelancers, card or forex fees on spend you pass through: anything serving this client costs (in ${currency}).`}>
      <div className="grid gap-3 border-b px-5 pb-4 sm:grid-cols-[1.2fr_1.6fr_1fr_1fr_auto] sm:items-end">
        <FormField id="c-cat" label="Kind">
          <NativeSelect id="c-cat" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as CostCategory })}>
            {COST_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {COST_CATEGORY_LABELS[c]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField id="c-desc" label="Description">
          <Input id="c-desc" maxLength={200} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </FormField>
        <FormField id="c-amount" label="Amount">
          <Input id="c-amount" type="number" step="any" value={f.amount} onChange={(e) => setF({ ...f, amount: Number(e.target.value) })} />
        </FormField>
        <FormField id="c-month" label={f.recurring ? "From month" : "Month"}>
          <Input id="c-month" type="month" value={f.month} onChange={(e) => setF({ ...f, month: e.target.value })} />
        </FormField>
        <Button disabled={add.isPending || !f.description || f.amount <= 0} loading={add.isPending} onClick={() => add.mutate(undefined)}>
          Add
        </Button>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <Switch checked={f.recurring} onCheckedChange={(v) => setF({ ...f, recurring: v })} />
          Every month
        </label>
        {f.recurring && (
          <FormField id="c-end" label="Until (optional)">
            <Input id="c-end" type="month" value={f.endMonth} onChange={(e) => setF({ ...f, endMonth: e.target.value })} />
          </FormField>
        )}
      </div>
      {costs.data?.length === 0 ? (
        <EmptyState icon={Wrench} title="No costs added" />
      ) : (
        <ul className="divide-y">
          {costs.data?.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5 text-sm">
              <span className="w-40 text-muted-foreground">{c.recurring ? `Monthly from ${monthLabel(c.month)}${c.endMonth ? ` to ${monthLabel(c.endMonth)}` : ""}` : monthLabel(c.month)}</span>
              <span className="min-w-0 flex-1 truncate">
                <b>{c.description}</b> <span className="text-muted-foreground">· {COST_CATEGORY_LABELS[c.category]}</span>
              </span>
              <span className="tabular-nums">{amount(c.amount, currency)}</span>
              <Button variant="ghost" size="icon-sm" aria-label="Remove cost" onClick={() => remove.mutate(c.id)}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}
