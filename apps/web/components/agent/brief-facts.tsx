"use client";

import type { AgentBrief } from "@ashniva/shared";
import { motion } from "motion/react";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";
import { platformName } from "./agent-ui";

const GOAL: Record<string, string> = { LEADS: "Leads", SALES: "Sales", TRAFFIC: "Website traffic", AWARENESS: "Awareness", APP_INSTALLS: "App installs", STORE_VISITS: "Store visits" };
const DEST: Record<string, string> = { LEAD_FORM: "Lead form on the platform", WEBSITE: "Website", WHATSAPP: "WhatsApp", CALL: "Call" };
const GENDER: Record<string, string> = { ALL: "Everyone", MALE: "Men", FEMALE: "Women" };

const LABEL: Partial<Record<keyof AgentBrief, string>> = {
  goal: "Goal",
  product: "Product",
  offer: "Offer",
  platforms: "Platforms",
  locations: "Locations",
  budget: "Budget",
  startDate: "Starts",
  endDate: "Ends",
  ageMin: "Age",
  gender: "Gender",
  languages: "Language",
  destination: "Where people go",
  websiteUrl: "Website",
  tone: "Tone",
};

/** The brief as label/value pairs, in a fixed order. `ageMin`/`ageMax` share one row. */
export function briefFacts(brief: AgentBrief, currency: string): { key: keyof AgentBrief; label: string; value: string | null }[] {
  const val = (k: keyof AgentBrief): string | null => {
    switch (k) {
      case "goal":
        return brief.goal ? (GOAL[brief.goal] ?? brief.goal) : null;
      case "platforms":
        return brief.platforms?.length ? brief.platforms.map(platformName).join(", ") : null;
      case "locations":
        return brief.locations?.length ? brief.locations.map((l) => l.name).join(", ") : null;
      case "budget":
        return brief.budget ? `${money(brief.budget.amount, brief.currency ?? currency, { decimals: 0 })} ${brief.budget.period === "DAILY" ? "/ day" : "total"}` : null;
      case "ageMin":
        return brief.ageMin || brief.ageMax ? `${brief.ageMin ?? 18}–${brief.ageMax ?? 65}` : null;
      case "gender":
        return brief.gender ? (GENDER[brief.gender] ?? brief.gender) : null;
      case "languages":
        return brief.languages?.length ? brief.languages.join(", ") : null;
      case "destination":
        return brief.destination ? (DEST[brief.destination] ?? brief.destination) : null;
      default: {
        const v = brief[k];
        return typeof v === "string" && v ? v : null;
      }
    }
  };
  return (Object.keys(LABEL) as (keyof AgentBrief)[]).map((key) => ({ key, label: LABEL[key]!, value: val(key) }));
}

/**
 * "What Ashniva understood from your brief": what she understood, and — dashed yellow — what she still has to ask.
 * Fields neither known nor asked about are left out.
 */
export function BriefFacts({ brief, asking, currency }: { brief: AgentBrief; asking: (keyof AgentBrief)[]; currency: string }) {
  const askingRows = new Set<keyof AgentBrief>(asking.map((k) => (k === "ageMax" ? "ageMin" : k)));
  const rows = briefFacts(brief, currency).filter((r) => r.value || askingRows.has(r.key));
  return (
    <div className="flex flex-col gap-3.5">
      <h2 className="type-section-title">What Ashniva understood from your brief</h2>
      <dl className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {rows.map((r, i) => {
          const missing = !r.value;
          return (
            <motion.div
              key={r.key}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.07 }}
              className={cn("rounded-2xl px-3.5 py-3", missing ? "border border-dashed border-warning/70 bg-warning-soft" : "bg-muted")}
            >
              <dt className="text-xs text-muted-foreground">{r.label}</dt>
              <dd className="mt-0.5 font-bold">{r.value ?? "? to be asked"}</dd>
            </motion.div>
          );
        })}
      </dl>
      {askingRows.size > 0 && (
        <p className="text-[0.8125rem] text-muted-foreground">
          The items in yellow are missing, so Ashniva is only asking about those.
        </p>
      )}
    </div>
  );
}
