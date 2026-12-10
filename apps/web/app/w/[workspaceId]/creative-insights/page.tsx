"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/app/page-header";
import { useWorkspace } from "@/components/app/workspace-context";
import { DateRangePicker } from "@/components/app/date-range-picker";
import { Competitors } from "@/components/creative-insights/competitors";
import { TaggedAds } from "@/components/creative-insights/tagged-ads";
import { WhatWorks } from "@/components/creative-insights/what-works";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

const TABS = [
  { key: "works", label: "What works" },
  { key: "ads", label: "Ads & tags" },
  { key: "competitors", label: "Competitors" },
] as const;
type Tab = (typeof TABS)[number]["key"];

/** Creative analytics: AI tags per ad creative, performance by tag, and competitor ads from the Meta Ad Library. */
export default function CreativeInsightsPage() {
  return (
    <Suspense>
      <CreativeInsights />
    </Suspense>
  );
}

function CreativeInsights() {
  const { workspace } = useWorkspace();
  const params = useSearchParams();
  const router = useRouter();
  const tab: Tab = (TABS.find((t) => t.key === params.get("tab"))?.key ?? "works") as Tab;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Creative insights"
        description="Every ad creative tagged by AI (hook, offer, format, people, colors, CTA, tone…) and what those tags do to your results. Plus what your competitors are running."
        actions={tab !== "competitors" && <DateRangePicker />}
      />
      <Tabs value={tab} onValueChange={(v) => router.replace(`/w/${workspace.id}/creative-insights${v === "works" ? "" : `?tab=${v}`}`, { scroll: false })}>
        <TabsList>
          {TABS.map((t) => (
            <TabsTrigger key={t.key} value={t.key}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {tab === "works" && <WhatWorks />}
      {tab === "ads" && <TaggedAds />}
      {tab === "competitors" && <Competitors />}
    </div>
  );
}
