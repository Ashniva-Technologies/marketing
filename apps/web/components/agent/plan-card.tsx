"use client";

import { type AgentPlan, type AgentPlatform } from "@ashniva/shared";
import { AlertTriangle, Coins, Loader2, MinusCircle, SlidersHorizontal } from "lucide-react";
import { motion } from "motion/react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AgentPlanChangeBody } from "@/lib/campaign-agent-queries";
import { money, moneyCompact, number, tokenCount } from "@/lib/format";
import { cn } from "@/lib/utils";
import { periodLabel, platformColor, platformName } from "./agent-ui";

/** Splits a whole number `total` over `weights` in proportion, as integers that add up exactly (largest remainder). */
function distribute(weights: number[], total: number): number[] {
  const w = weights.map((x) => Math.max(0, x));
  const sum = w.reduce((a, b) => a + b, 0);
  const raw = w.map((x) => (sum > 0 ? (x / sum) * total : total / w.length));
  const out = raw.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (left <= 0) break;
    out[i]! += 1;
    left -= 1;
  }
  return out;
}

/** Whole-number percentages from 0..1 shares, always summing to 100. */
export const toPercents = (shares: number[]): number[] => (shares.length ? distribute(shares, 100) : []);

/**
 * Move one platform's slider to `value`% and spread the rest over the others in proportion to what they had
 * (evenly when they were all at 0), so the total stays exactly 100.
 */
export function rebalanceShares(pcts: number[], index: number, value: number): number[] {
  if (pcts.length <= 1) return [100];
  const v = Math.round(Math.min(100, Math.max(0, value)));
  const others = pcts.map((p, i) => (i === index ? 0 : Math.max(0, p)));
  const hasWeight = others.some((p) => p > 0);
  const weights = others.map((p, i) => (i === index ? 0 : hasWeight ? p : 1));
  const rest = distribute(weights, 100 - v);
  return rest.map((p, i) => (i === index ? v : p));
}

/** Donut of the budget split; segments draw in one after another. */
export function SharesDonut({ items, center, size = 150 }: { items: { key: string; share: number; color: string }[]; center: React.ReactNode; size?: number }) {
  const r = 15.9155; // circumference 100
  const lens = items.map((it) => Math.max(0, it.share * 100));
  const starts = lens.map((_, i) => lens.slice(0, i).reduce((a, b) => a + b, 0));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 42 42" className="size-full -rotate-90" aria-hidden>
        <circle cx="21" cy="21" r={r} fill="none" stroke="var(--muted)" strokeWidth="7" />
        {items.map((it, i) => {
          const len = lens[i]!;
          const start = starts[i]!;
          return (
            <motion.circle
              key={it.key}
              cx="21"
              cy="21"
              r={r}
              fill="none"
              stroke={it.color}
              strokeWidth="7"
              strokeDashoffset={-start}
              initial={{ strokeDasharray: `0 100` }}
              animate={{ strokeDasharray: `${len} ${100 - len}` }}
              transition={{ duration: 0.8, delay: 0.1 + i * 0.25, ease: [0.16, 1, 0.3, 1] }}
            />
          );
        })}
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center text-xs text-muted-foreground">{center}</div>
    </div>
  );
}

export function PlanCard({
  plan,
  currency,
  period,
  canEdit,
  active,
  pending,
  editing,
  onEditingChange,
  onApprove,
  onChange,
}: {
  plan: AgentPlan;
  currency: string;
  period?: "DAILY" | "TOTAL";
  canEdit: boolean;
  /** The run is still at the plan step (buttons show only then). */
  active: boolean;
  pending?: "build" | "plan" | null;
  editing: boolean;
  onEditingChange: (v: boolean) => void;
  onApprove: () => void;
  onChange: (body: AgentPlanChangeBody) => void;
}) {
  const total = plan.allocations.reduce((a, b) => a + b.budget, 0);
  const pct = toPercents(plan.allocations.map((a) => a.share));
  const fc = plan.forecast;

  return (
    <div className="flex flex-col gap-5">
      <h2 className="type-section-title">
        Plan · {money(total, currency, { decimals: 0 })} {periodLabel(period)}
      </h2>

      <div className="flex flex-wrap items-center gap-6">
        <SharesDonut
          items={plan.allocations.map((a, i) => ({ key: a.platform, share: a.share, color: platformColor(a.platform, i) }))}
          center={
            <span>
              <b className="block text-lg font-extrabold text-foreground tabular">{moneyCompact(total, currency)}</b>
              {period === "DAILY" ? "per day" : "total budget"}
            </span>
          }
        />
        <ul className="flex min-w-0 flex-[1_1_260px] flex-col gap-2.5">
          {plan.allocations.map((a, i) => (
            <motion.li
              key={a.platform}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 + i * 0.1 }}
              className="rounded-2xl border px-3.5 py-3"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <b style={{ color: platformColor(a.platform, i) }}>
                  {platformName(a.platform)} · {money(a.budget, currency, { decimals: 0 })} ({pct[i]}%)
                </b>
                <span className="truncate text-xs text-muted-foreground">{a.adAccountName}</span>
              </div>
              <p className="mt-1 text-[0.8125rem] text-muted-foreground">{a.structure.summary}</p>
              {a.reason && <p className="mt-1 text-xs text-muted-foreground"><span className="font-semibold text-foreground">Why? </span>{a.reason}</p>}
            </motion.li>
          ))}
        </ul>
      </div>

      {fc.results ? (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <Stat label="Estimated results" value={`${number(fc.results.low)}–${number(fc.results.high)}`} />
          <Stat label="Estimated cost / result" value={fc.costPerResult ? `${money(fc.costPerResult.low, currency, { decimals: 0 })}–${money(fc.costPerResult.high, currency, { decimals: 0 })}` : "—"} />
          <Stat label="AI tokens" value={`~${tokenCount(plan.estimatedTokens)}`} />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[2fr_1fr]">
          <div className="rounded-2xl bg-muted px-3.5 py-3 text-sm">
            <div className="font-bold">Not enough data to forecast yet</div>
            <div className="mt-0.5 text-xs text-muted-foreground">A few days after the campaign runs, Ashniva will forecast from real data.</div>
          </div>
          <Stat label="AI tokens" value={`~${tokenCount(plan.estimatedTokens)}`} />
        </div>
      )}
      {fc.basis && <p className="-mt-2 text-[0.8125rem] text-muted-foreground">{fc.basis}</p>}

      {plan.warnings.length > 0 && (
        <ul className="flex flex-col gap-1.5" aria-label="Warnings">
          {plan.warnings.map((w) => (
            <li key={w} className="flex gap-2 rounded-xl bg-warning-soft px-3 py-2 text-[0.8125rem] text-warning">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span className="text-foreground">{w}</span>
            </li>
          ))}
        </ul>
      )}

      {plan.skipped.length > 0 && (
        <div className="text-[0.8125rem]">
          <div className="mb-1 font-semibold">Not included for now:</div>
          <ul className="flex flex-col gap-1">
            {plan.skipped.map((s) => (
              <li key={s.platform} className="flex gap-2 text-muted-foreground">
                <MinusCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                <span>
                  <span className="font-medium text-foreground">{platformName(s.platform)}</span> — {s.reason}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {active && canEdit && !editing && (
        <div className="flex flex-wrap gap-2">
          <Button className="rounded-full" onClick={onApprove} disabled={!!pending}>
            {pending === "build" && <Loader2 className="animate-spin" />}
            Looks good, build it
          </Button>
          <Button variant="secondary" className="rounded-full" onClick={() => onEditingChange(true)} disabled={!!pending}>
            <SlidersHorizontal /> Change budget
          </Button>
        </div>
      )}

      {active && canEdit && editing && (
        <BudgetEditor plan={plan} currency={currency} pending={pending === "plan"} onCancel={() => onEditingChange(false)} onSave={(body) => onChange(body)} />
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-muted px-3.5 py-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-lg font-extrabold tabular">{value}</div>
    </div>
  );
}

/** Sliders per platform (always summing to 100%) and the total budget; saving asks Ashniva to redo the plan. */
export function BudgetEditor({
  plan,
  currency,
  pending,
  onCancel,
  onSave,
}: {
  plan: AgentPlan;
  currency: string;
  pending?: boolean;
  onCancel: () => void;
  onSave: (body: AgentPlanChangeBody) => void;
}) {
  const uid = useId();
  const startTotal = plan.allocations.reduce((a, b) => a + b.budget, 0);
  const [pcts, setPcts] = useState(() => toPercents(plan.allocations.map((a) => a.share)));
  const [budget, setBudget] = useState(String(Math.round(startTotal)));
  const amount = Number(budget);
  const validBudget = Number.isFinite(amount) && amount > 0 && amount <= 1e9;

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!validBudget) return;
    const shares = Object.fromEntries(plan.allocations.map((a, i) => [a.platform, pcts[i]! / 100])) as Record<AgentPlatform, number>;
    onSave({ shares, budget: amount });
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-4 rounded-2xl border bg-card p-4 animate-rise" aria-label="Change budget">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${uid}-total`}>Total budget ({currency})</Label>
        <Input
          id={`${uid}-total`}
          type="number"
          inputMode="numeric"
          min={1}
          value={budget}
          onChange={(e) => setBudget(e.target.value)}
          aria-invalid={!validBudget}
          className="max-w-48 tabular"
        />
        {!validBudget && <span className="text-xs text-destructive">Enter a valid budget</span>}
      </div>
      {plan.allocations.length > 1 &&
        plan.allocations.map((a, i) => (
          <div key={a.platform} className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <Label htmlFor={`${uid}-${a.platform}`}>{platformName(a.platform)}</Label>
              <span className="text-muted-foreground tabular">
                {pcts[i]}% · {validBudget ? money((amount * pcts[i]!) / 100, currency, { decimals: 0 }) : "—"}
              </span>
            </div>
            <input
              id={`${uid}-${a.platform}`}
              type="range"
              min={0}
              max={100}
              step={1}
              value={pcts[i]}
              onChange={(e) => setPcts((p) => rebalanceShares(p, i, Number(e.target.value)))}
              aria-valuetext={`${pcts[i]}%`}
              className={cn("h-2 w-full cursor-pointer appearance-auto")}
              style={{ accentColor: platformColor(a.platform, i) }}
            />
          </div>
        ))}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" className="rounded-full" disabled={!validBudget || pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Coins />}
          Update plan
        </Button>
        <Button type="button" variant="ghost" className="rounded-full" onClick={onCancel} disabled={pending}>
          Cancel
        </Button>
        <span className="text-xs text-muted-foreground tabular">Total: {pcts.reduce((a, b) => a + b, 0)}%</span>
      </div>
    </form>
  );
}
