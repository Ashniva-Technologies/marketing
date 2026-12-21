"use client";

import type { DashboardDoc } from "@ashniva/shared";
import { Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useDashboardActions } from "@/lib/studio-queries";

/** "Show me spend and leads by platform" becomes a draft that opens in the editor. */
export function AiBuild({ ws }: { ws: string }) {
  const router = useRouter();
  const actions = useDashboardActions(ws);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const build = async () => {
    setBusy(true);
    try {
      const made = await api<{ name: string; doc: DashboardDoc }>(`/workspaces/${ws}/dashboards-ai`, { method: "POST", body: { request: text.trim() } });
      const created = await actions.create.mutateAsync({ name: made.name, templateKey: "ai" });
      await actions.saveDraft(created.id, made.doc, 1);
      router.push(`/w/${ws}/dashboards/${created.id}/edit`);
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <form className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3" onSubmit={(e) => { e.preventDefault(); if (text.trim().length >= 5) void build(); }}>
      <Sparkles className="size-4 text-primary" aria-hidden />
      <input aria-label="Describe the dashboard you want" maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Describe the dashboard you want, e.g. spend, leads and cost per lead by platform" className="h-9 min-w-56 flex-1 rounded-lg border bg-card px-3 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" />
      <Button size="sm" type="submit" disabled={busy || text.trim().length < 5}>{busy ? "Building…" : "Build with AI"}</Button>
    </form>
  );
}
