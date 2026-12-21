"use client";

import type { ArchivedDashboardDTO } from "@ashniva/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useDashboardActions } from "@/lib/studio-queries";

/** Archived dashboards, kept 30 days. Public links and email schedules don't come back with them. */
export function ArchivedDashboards({ ws }: { ws: string }) {
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ["dashboards-archived", ws], queryFn: () => api<ArchivedDashboardDTO[]>(`/workspaces/${ws}/dashboards-archived`), enabled: open });
  const actions = useDashboardActions(ws);
  return (
    <section aria-label="Archived dashboards" className="space-y-2">
      <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide archived" : "Show archived"}</Button>
      {open && q.data?.length === 0 && <p className="text-sm text-muted-foreground">Nothing archived.</p>}
      {open && !!q.data?.length && (
        <ul className="divide-y rounded-xl border bg-card">
          {q.data.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
              <span className="min-w-0 truncate font-medium">{d.name}</span>
              <span className="ml-auto shrink-0 text-xs text-muted-foreground">Deleted on {new Date(d.deletesAt).toLocaleDateString()}</span>
              <Button variant="outline" size="sm" disabled={actions.unarchive.isPending} onClick={() => actions.unarchive.mutate(d.id, { onSuccess: () => toast.success("Restored"), onError: (e) => toast.error(e.message) })}>Restore</Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
