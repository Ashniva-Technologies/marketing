"use client";

import { PLATFORM_INFO, type AlertActionInfoDTO } from "@ashniva/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { BellOff, CheckCircle2, PauseCircle, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { PlatformIcon } from "@/components/platform-icon";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { longDate } from "@/lib/format";

export default function AlertActionPage() {
  return (
    <Suspense>
      <Confirm />
    </Suspense>
  );
}

/** Where the one-click links in alerts land: says what will happen and waits for one more click. */
function Confirm() {
  const token = useSearchParams().get("t") ?? "";
  const path = `/alert-actions/${encodeURIComponent(token)}`;
  const info = useQuery({ queryKey: ["alert-action", token], queryFn: () => api<AlertActionInfoDTO>(path), enabled: Boolean(token), retry: false });
  const run = useMutation({ mutationFn: () => api<{ done: "paused" | "muted"; until?: string }>(path, { method: "POST" }) });
  const d = info.data;

  return (
    <main className="relative isolate flex min-h-dvh items-center justify-center overflow-hidden bg-background px-4 py-10">
      <div
        aria-hidden
        className="absolute inset-0 -z-10 bg-[radial-gradient(55%_45%_at_50%_0%,color-mix(in_oklch,var(--primary-soft)_85%,transparent),transparent_70%),radial-gradient(35%_35%_at_90%_80%,color-mix(in_oklch,var(--sky-soft)_60%,transparent),transparent_70%)]"
      />
      <Card className="w-full max-w-md gap-5 rounded-2xl p-6 shadow-soft-3 animate-rise sm:p-7">
        {!token || info.isError ? (
          <>
            <span className="flex size-12 items-center justify-center rounded-2xl bg-warning-soft text-warning shadow-soft-1">
              <TriangleAlert className="size-6" aria-hidden />
            </span>
            <div>
              <h1 className="text-xl font-extrabold tracking-[-0.01em]">This link can&apos;t be used</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {!token ? "The link is incomplete." : info.error instanceof Error ? info.error.message : "It may have expired."}
              </p>
            </div>
            <Button asChild variant="outline"><Link href="/app">Open Ashniva Ads</Link></Button>
          </>
        ) : !d ? (
          <div role="status" aria-busy="true" aria-label="Loading" className="space-y-4">
            <div className="flex items-center gap-3">
              <Skeleton className="size-10 rounded-xl" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-3 w-1/3" />
              </div>
            </div>
            <Skeleton className="h-14 rounded-lg" />
            <Skeleton className="h-10 w-48 rounded-lg" />
          </div>
        ) : run.isSuccess ? (
          <>
            <span className="flex size-12 items-center justify-center rounded-2xl bg-success-soft text-success shadow-soft-1 animate-rise">
              <CheckCircle2 className="size-6" aria-hidden />
            </span>
            <div>
              <h1 className="text-xl font-extrabold tracking-[-0.01em]">{run.data.done === "paused" ? "Campaign paused" : "Alerts muted"}</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {run.data.done === "paused" ? `${d.campaignName} is paused on ${PLATFORM_INFO[d.platform].name}.` : `You won't get unusual-spend alerts for ${d.campaignName} until ${run.data.until ? longDate(run.data.until) : "then"}.`}
              </p>
            </div>
            <Button asChild><Link href={`/w/${d.workspaceId}/campaigns`}>Go to campaigns</Link></Button>
          </>
        ) : (
          <>
            <div className="flex items-center gap-3">
              <PlatformIcon platform={d.platform} size="lg" />
              <div className="min-w-0">
                <div className="truncate text-[1.0625rem] font-bold">{d.campaignName}</div>
                <div className="text-[0.8125rem] text-muted-foreground">{PLATFORM_INFO[d.platform].name} · {d.workspaceName}</div>
              </div>
            </div>
            <div className="flex items-start gap-3 rounded-xl border bg-sunken p-3.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-ink">
                {d.action === "pause" ? <PauseCircle className="size-[18px]" aria-hidden /> : <BellOff className="size-[18px]" aria-hidden />}
              </span>
              <p className="text-sm">
                {d.action === "pause"
                  ? `Pause this campaign on ${PLATFORM_INFO[d.platform].name}. Its ads stop running until you turn it back on.`
                  : `Stop unusual-spend alerts for this campaign for ${d.days === 1 ? "a day" : `${d.days} days`}.`}
              </p>
            </div>
            {d.note && <p className="text-sm text-muted-foreground">{d.note}</p>}
            {run.isError && <p role="alert" className="rounded-lg bg-destructive-soft px-3 py-2 text-sm font-medium text-destructive animate-rise">{run.error instanceof Error ? run.error.message : "That didn't work."}</p>}
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => run.mutate()} loading={run.isPending} disabled={run.isPending || !d.available}>
                {d.action === "pause" ? "Pause campaign" : "Mute alerts"}
              </Button>
              <Button asChild variant="outline"><Link href={`/w/${d.workspaceId}/campaigns`}>Cancel</Link></Button>
            </div>
          </>
        )}
      </Card>
    </main>
  );
}
