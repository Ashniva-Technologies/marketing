"use client";

import { CONVERSION_STATUS_LABELS, GOOGLE_CHECK_LABELS, LEAD_STATUS_LABELS } from "@ashniva/shared";
import { ArrowUpRight, RotateCw } from "lucide-react";
import Link from "next/link";
import { ErrorState } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useConversionActions, useConversionEvent } from "./api";
import { ConversionStatusBadge } from "./status-badge";

const MATCH_LABELS: Record<string, string> = { lead_id: "Meta lead id", email: "Email (hashed)", phone: "Phone (hashed)" };
const rise = (i: number) => ({ "--i": i }) as React.CSSProperties;

const Json = ({ value }: { value: unknown }) => (
  <pre className="surface-sunken max-h-96 overflow-auto p-3.5 font-mono text-xs leading-relaxed">{value ? JSON.stringify(value, null, 2) : "Nothing yet."}</pre>
);

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-medium [overflow-wrap:anywhere]">{children}</dd>
    </>
  );
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="surface-sunken min-w-0 px-3 py-2.5">
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      <p className="mt-0.5 truncate text-lg font-extrabold tracking-[-0.02em] tabular">{value}</p>
    </div>
  );
}

export function EventSheet({ workspaceId, eventId, canRetry, onClose }: { workspaceId: string; eventId: string | null; canRetry: boolean; onClose: () => void }) {
  const event = useConversionEvent(workspaceId, eventId);
  const { retry } = useConversionActions(workspaceId);
  const e = event.data;
  return (
    <Sheet open={Boolean(eventId)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="gap-0 data-[side=right]:sm:max-w-[440px]">
        <SheetHeader className="gap-1.5 px-[22px] pt-[22px] pb-4">
          <p className="text-[0.8125rem] font-semibold text-muted-foreground">{e ? `Event · ${CONVERSION_STATUS_LABELS[e.status]}` : "Event"}</p>
          <SheetTitle>{e ? `${e.eventName} · ${e.leadName}` : "Event"}</SheetTitle>
          <SheetDescription>{e ? (e.source === "website" ? "Seen on your website and sent from the server" : e.source === "offline" ? "An imported store or offline sale, sent as a Purchase" : e.predicted ? "Sent early with the lead's predicted value, so value-based bidding can learn before the real outcome" : `Sent when the lead became ${LEAD_STATUS_LABELS[e.stage]}`) : "Loading the event"}</SheetDescription>
        </SheetHeader>
        <div className="flex-1 space-y-5 overflow-y-auto px-[22px] pb-6 text-sm">
          {event.isError ? (
            <ErrorState message={event.error.message} onRetry={() => event.refetch()} />
          ) : !e ? (
            <div className="space-y-3" role="status" aria-busy="true" aria-label="Loading event">
              <Skeleton className="h-16 rounded-xl" />
              <Skeleton className="h-40 rounded-xl" />
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 animate-rise">
                <ConversionStatusBadge status={e.status} />
                {e.predicted && <span className="rounded-full bg-sky-soft px-2 py-0.5 text-xs font-semibold text-sky-ink">Predicted value</span>}
                {e.simulated && <span className="text-xs text-muted-foreground">Sample data: nothing left Ashniva</span>}
              </div>
              {e.error && (
                <p className="rounded-xl border border-destructive/20 bg-destructive-soft px-3 py-2.5 text-sm text-destructive animate-rise">{e.error}</p>
              )}
              <div className="grid grid-cols-3 gap-2.5 animate-rise" style={rise(1)}>
                <Fact label="Attempts" value={e.attempts} />
                <Fact label="Took" value={e.durationMs == null ? "–" : e.durationMs < 1000 ? `${e.durationMs} ms` : `${(e.durationMs / 1000).toFixed(1)} s`} />
                <Fact label="Keys" value={e.matchKeys.length} />
              </div>
              <Tabs defaultValue="summary" className="gap-4 animate-rise" style={rise(2)}>
                <TabsList>
                  <TabsTrigger value="summary">Summary</TabsTrigger>
                  <TabsTrigger value="payload">Sent data</TabsTrigger>
                  <TabsTrigger value="response">Response</TabsTrigger>
                </TabsList>
                <TabsContent value="summary">
                  <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2.5">
                    <Row label="Created">{timeAgo(e.createdAt)}</Row>
                    <Row label="Delivered">{e.sentAt ? timeAgo(e.sentAt) : "Not yet"}</Row>
                    {e.googleCheck && e.googleCheck !== "REJECTED" && <Row label="Google">{GOOGLE_CHECK_LABELS[e.googleCheck]}</Row>}
                    <Row label="Matched by">{e.matchKeys.map((k) => MATCH_LABELS[k] ?? k).join(", ") || "Nothing to match"}</Row>
                    <Row label="Campaign">{e.campaignName ?? "Unknown"}</Row>
                    <Row label="Event id"><span className="font-mono text-xs">{e.eventId}</span></Row>
                  </dl>
                </TabsContent>
                <TabsContent value="payload">
                  <Json value={e.payload} />
                </TabsContent>
                <TabsContent value="response">
                  <Json value={e.response} />
                </TabsContent>
              </Tabs>
            </>
          )}
        </div>
        {e && (
          <div className="flex flex-wrap justify-end gap-2.5 border-t px-[22px] py-4">
            <Button asChild variant="outline">
              <Link href={`/w/${workspaceId}/leads?platform=META`}>Open leads <ArrowUpRight /></Link>
            </Button>
            {canRetry && (e.status === "FAILED" || e.status === "SKIPPED") && e.matchKeys.length > 0 && (
              <Button onClick={() => retry.mutate(e.id)} disabled={retry.isPending}>
                <RotateCw className={cn(retry.isPending && "animate-spin")} /> Retry
              </Button>
            )}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
