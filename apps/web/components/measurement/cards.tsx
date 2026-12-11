"use client";

import { Lightbulb, PieChart, Search } from "lucide-react";
import Link from "next/link";
import { useWorkspace } from "@/components/app/workspace-context";
import { Card } from "@/components/ui/card";

const CARDS = [
  { href: "reports/why", icon: Lightbulb, title: "Why did this change?", text: "Split a KPI change across platforms, campaigns, ad sets and ads, with tired ads, changes and tracking problems." },
  { href: "reports/search", icon: Search, title: "Search & GA4", text: "Google Analytics 4 and Search Console: organic vs paid, top queries, branded split and paid–organic overlap." },
  { href: "reports/mmm", icon: PieChart, title: "Marketing mix model", text: "A model estimate of what each channel (TV and print too) adds, response curves and a budget split." },
] as const;

/** Link cards to the measurement reports, shown on the Reports page. */
export function MeasurementCards() {
  const { workspace } = useWorkspace();
  return (
    <div className="grid gap-4 md:grid-cols-3" data-testid="measurement-cards">
      {CARDS.map((c) => (
        <Link key={c.href} href={`/w/${workspace.id}/${c.href}`} className="group block rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
          <Card className="lift flex h-full flex-row items-start gap-3 p-5 group-hover:border-primary/40">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary-ink"><c.icon className="size-5" aria-hidden /></span>
            <div className="min-w-0 flex-1">
              <h3 className="text-[0.9375rem] font-bold">{c.title}</h3>
              <p className="text-sm text-muted-foreground">{c.text}</p>
            </div>
          </Card>
        </Link>
      ))}
    </div>
  );
}
