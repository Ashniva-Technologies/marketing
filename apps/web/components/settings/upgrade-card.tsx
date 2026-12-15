"use client";

import { FEATURE_LABELS, PLANS, minimumPlanFor, type Feature } from "@ashniva/shared";
import { Sparkles } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useCatalog } from "@/lib/catalog";

/** Shown in place of a feature the organization's plan doesn't include. */
export function UpgradeCard({ feature, workspaceId, description, name }: { feature: Feature; workspaceId: string; description: string; name?: string }) {
  useCatalog();
  const plan = PLANS[minimumPlanFor(feature)];
  return (
    <Card className="relative items-center gap-3 overflow-hidden bg-linear-160 from-primary-soft/70 via-card to-lilac-soft/50 px-6 py-12 text-center animate-rise">
      <span className="flex size-[52px] items-center justify-center rounded-2xl bg-card text-primary shadow-soft-2">
        <Sparkles className="size-[22px]" aria-hidden />
      </span>
      <h3 className="text-base font-bold tracking-[-0.01em]">{name ?? FEATURE_LABELS[feature]} is on the {plan.name} plan</h3>
      <p className="max-w-md text-sm text-muted-foreground">{description}</p>
      <Button asChild className="mt-2">
        <Link href={`/w/${workspaceId}/settings/billing`}>View plans</Link>
      </Button>
    </Card>
  );
}
