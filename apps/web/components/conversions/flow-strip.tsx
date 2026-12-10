import type { ConversionStatsDTO } from "@ashniva/shared";
import { Contact, Radio, Zap, type LucideIcon } from "lucide-react";
import { AnimatedNumber } from "@/components/animated-number";
import { SectionCard } from "@/components/ui/section-card";
import { cn } from "@/lib/utils";

const count = (v: number) => Math.round(v).toLocaleString("en-IN");

function Node({ icon: Icon, title, value, label, pulse }: { icon: LucideIcon; title: string; value: number; label: string; pulse?: string }) {
  return (
    <div className="grid min-w-0 gap-1">
      <span className="flex items-center gap-2.5 text-[0.8125rem] font-semibold text-muted-foreground">
        {/* Remounting on a new value of `pulse` replays the pop. */}
        <span key={pulse} className={cn("flex size-[34px] shrink-0 items-center justify-center rounded-[11px] bg-primary-soft text-primary-ink", pulse && "animate-in zoom-in-75 duration-500 ease-spring")}>
          <Icon className="size-4" aria-hidden />
        </span>
        {title}
      </span>
      <b className="text-[1.875rem] leading-[1.1] font-extrabold tracking-[-0.02em] tabular">
        <AnimatedNumber value={value} format={count} />
      </b>
      <small className="truncate text-[0.8125rem] text-muted-foreground">{label}</small>
    </div>
  );
}

/** The dashed wire between two nodes; a dot travels along it while sending is live. */
function Wire({ active, delay }: { active: boolean; delay?: string }) {
  return (
    <div
      aria-hidden
      className="relative ml-4 h-7 w-0.5 bg-[repeating-linear-gradient(180deg,var(--input)_0_6px,transparent_6px_11px)] md:mx-0 md:h-0.5 md:w-auto md:bg-[repeating-linear-gradient(90deg,var(--input)_0_6px,transparent_6px_11px)]"
    >
      {active && (
        <span
          className="absolute -left-[3px] hidden size-2 rounded-full md:block bg-primary shadow-[0_0_0_4px_color-mix(in_oklch,var(--primary)_20%,transparent)] animate-travel md:-top-[3px] md:left-0"
          style={{ animationDelay: delay }}
        />
      )}
    </div>
  );
}

/** Leads → Ashniva → Meta: where each lead stage is right now. */
export function FlowStrip({ stats, live }: { stats: ConversionStatsDTO; live: boolean }) {
  const total = stats.sent + stats.failed + stats.skipped + stats.queued;
  return (
    <SectionCard
      rise
      title="Flow"
      description="Where each lead stage is right now"
      action={<span className="text-[0.8125rem] text-muted-foreground">Last 7 days</span>}
      aria-label="How events flow, last 7 days"
    >
      <div className="grid grid-cols-1 gap-2 py-1 md:grid-cols-[minmax(0,1fr)_70px_minmax(0,1fr)_70px_minmax(0,1fr)] md:items-center md:gap-0">
        <Node icon={Contact} title="Leads" value={total} label="stage changes" />
        <Wire active={live} />
        <Node icon={Zap} title="Ashniva" value={stats.queued} label="waiting to send" />
        <Wire active={live} delay="1.2s" />
        <Node icon={Radio} title="Meta" value={stats.sent} label="accepted" pulse={live ? (stats.lastSentAt ?? undefined) : undefined} />
      </div>
    </SectionCard>
  );
}
