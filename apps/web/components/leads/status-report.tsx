"use client";

import type { LeadStatusReport } from "@ashniva/shared";
import { money } from "@/lib/format";

const pct = (n: number, of: number) => (of > 0 ? `${Math.round((n / of) * 100)}%` : "—");
const dur = (v: number | null, unit: "h" | "d") => (v == null ? "—" : unit === "h" ? (v >= 48 ? `${(v / 24).toFixed(1)} days` : `${v.toFixed(1)} hours`) : `${v.toFixed(1)} days`);

/** The sales / operation report of Lead ROI: funnel from genuine leads to paid, lost leads by responsible area, time between steps, alerts. */
export function StatusReportPanel({ report, currency }: { report: LeadStatusReport; currency: string }) {
  const f = report.funnel;
  const steps: { label: string; n: number; of: number }[] = [
    { label: "Genuine leads", n: f.genuine, of: f.leads },
    { label: "Qualified", n: f.qualified, of: f.genuine },
    { label: "Forwarded to operations", n: f.forwarded, of: f.qualified },
    { label: "Bookings confirmed", n: f.booked, of: f.forwarded || f.genuine },
    { label: "Deployed", n: f.deployed, of: f.booked },
    { label: "Paid", n: f.paid, of: f.booked },
  ];
  const lostMax = Math.max(1, ...report.lostByArea.map((a) => a.count));
  return (
    <div className="space-y-5 border-t px-5 py-4" data-testid="status-report" aria-label="Sales and operation report">
      <div className="grid gap-5 md:grid-cols-2">
        <section className="space-y-2">
          <h3 className="text-[0.8125rem] font-semibold text-muted-foreground">Funnel</h3>
          <ol className="space-y-1.5 text-sm">
            <li className="flex justify-between"><span>All leads</span><span className="tabular-nums font-semibold">{f.leads}</span></li>
            {steps.map((s) => (
              <li key={s.label} className="flex justify-between gap-3">
                <span>{s.label}</span>
                <span className="tabular-nums"><span className="font-semibold">{s.n}</span> <span className="text-muted-foreground">{pct(s.n, s.of)}</span></span>
              </li>
            ))}
            <li className="flex justify-between border-t pt-1.5">
              <span>Net bookings <span className="text-muted-foreground">({f.cancelledAfterBooking} cancelled after booking)</span></span>
              <span className="tabular-nums font-semibold">{f.netBooked}</span>
            </li>
          </ol>
          <p className="text-xs text-muted-foreground">Booked {money(report.bookingValue, currency)} net · paid {money(report.paidAmount, currency)} before refunds. Deployed and Paid are reported here; they are not sent to Meta or Google.</p>
        </section>
        <section className="space-y-2">
          <h3 className="text-[0.8125rem] font-semibold text-muted-foreground">Lost leads by who can fix it</h3>
          {report.lostByArea.length === 0 ? (
            <p className="text-sm text-muted-foreground">No lost leads in this range.</p>
          ) : (
            <ul className="space-y-1.5 text-sm">
              {report.lostByArea.map((a) => (
                <li key={a.area}>
                  <div className="flex justify-between"><span>{a.label}</span><span className="tabular-nums font-semibold">{a.count}</span></div>
                  <div className="h-1.5 rounded-full bg-sunken"><div className="h-full rounded-full bg-foreground/70" style={{ width: `${(a.count / lostMax) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
          )}
          {report.lost.noReason > 0 && <p className="text-xs text-muted-foreground">{report.lost.noReason} lost without a reason: add one under Needs lost reason.</p>}
          {report.lostByReason.length > 0 && (
            <ul className="space-y-0.5 pt-1 text-xs text-muted-foreground">
              {report.lostByReason.slice(0, 5).map((r) => <li key={`${r.reason}-${r.area}`}>{r.label} · {r.count}</li>)}
            </ul>
          )}
        </section>
      </div>
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,150px),1fr))] gap-3 text-sm">
        {([
          ["To qualify", dur(report.timeInStage.hoursToQualify, "h")],
          ["To forward", dur(report.timeInStage.hoursToForward, "h")],
          ["To booking", dur(report.timeInStage.daysToBooking, "d")],
          ["To deployment", dur(report.timeInStage.daysToDeploy, "d")],
          ["To payment", dur(report.timeInStage.daysToPaid, "d")],
        ] as const).map(([k, v]) => (
          <div key={k} className="surface-sunken px-3.5 py-3"><dt className="text-xs font-semibold text-muted-foreground">{k}</dt><dd className="font-bold tabular-nums">{v}</dd></div>
        ))}
        <div className="surface-sunken px-3.5 py-3"><dt className="text-xs font-semibold text-muted-foreground">Profile unavailable</dt><dd className="font-bold tabular-nums">{report.opsAlerts}</dd></div>
      </dl>
    </div>
  );
}
