"use client";

import type { ReportResult } from "@ashniva/shared";
import { useQuery } from "@tanstack/react-query";
import { Download, FileX } from "lucide-react";
import { useParams } from "next/navigation";
import { useEffect } from "react";
import { EmptyState } from "@/components/app/states";
import { ReportView } from "@/components/reports/report-view";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { longDate } from "@/lib/format";

/** Public, white-labelled report shared via link. No sign-in. */
export default function SharedReportPage() {
  const { token } = useParams<{ token: string }>();
  const report = useQuery({
    queryKey: ["public-report", token],
    queryFn: () => api<ReportResult>(`/public/reports/${token}`),
    retry: false,
  });

  useEffect(() => {
    if (report.data) document.title = `${report.data.name} · ${report.data.branding.name}`;
  }, [report.data]);

  if (report.isError) {
    return (
      <div className="flex min-h-svh items-center justify-center bg-background px-5">
        <EmptyState className="surface-card w-full max-w-md" icon={FileX} title="This report isn't available" description="The link may have been turned off. Ask the sender for a new one." />
      </div>
    );
  }

  const r = report.data;
  return (
    <div className="min-h-svh bg-background">
      <header className="sticky top-0 z-30 border-b bg-card/85 backdrop-blur-md" style={r ? { borderTop: `3px solid ${r.branding.color}` } : undefined}>
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3.5">
          {r ? (
            r.branding.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={r.branding.logoUrl} alt={r.branding.name} className="max-h-8 max-w-[180px] object-contain" />
            ) : (
              <span className="truncate text-base font-extrabold tracking-[-0.01em] animate-rise" style={{ color: r.branding.color }}>{r.branding.name}</span>
            )
          ) : (
            <Skeleton className="h-6 w-40" />
          )}
          {r && (
            <Button asChild variant="outline" size="sm">
              <a href={`/api/public/reports/${token}?format=pdf`}><Download /> Download PDF</a>
            </Button>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-6 px-5 py-7 sm:py-9">
        {!r ? (
          <div role="status" aria-busy="true" aria-label="Loading report" className="space-y-5">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-9 w-full max-w-80" />
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,150px),1fr))] gap-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-[92px] rounded-xl" />
              ))}
            </div>
            <Skeleton className="h-64 rounded-xl" />
          </div>
        ) : (
          <>
            <div className="space-y-1.5 animate-rise">
              <p className="text-[0.8125rem] font-semibold text-muted-foreground">{r.workspaceName}</p>
              <h1 className="type-page-title">{r.name}</h1>
              <p className="text-[0.9375rem] text-muted-foreground">
                {longDate(r.range.from)} – {longDate(r.range.to)}
                {r.compareRange && ` · compared with the previous ${r.series.length} days`}
              </p>
            </div>
            <ReportView result={r} />
            <footer className="flex flex-wrap justify-between gap-2 border-t pt-4 text-[0.8125rem] text-muted-foreground">
              <span>{r.branding.footer ?? `Prepared by ${r.branding.name}`}</span>
              <span>Updated {new Date(r.generatedAt).toLocaleString()}</span>
            </footer>
          </>
        )}
      </main>
    </div>
  );
}
