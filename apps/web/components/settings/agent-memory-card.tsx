"use client";

import type { AgentMemoryDTO } from "@ashniva/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Brain, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { toastError } from "@/lib/forms";

const KIND = { answer: "Saved answer", data: "Fresh numbers", waiting: "Needs an answer" } as const;

/** What Ask AI remembers in this workspace: these are answered without using AI tokens. */
export function AgentMemoryCard() {
  const { workspace, can } = useWorkspace();
  const base = `/workspaces/${workspace.id}/copilot/memory`;
  const queryClient = useQueryClient();
  const key = ["agent-memory", workspace.id];
  const list = useQuery({ queryKey: key, queryFn: () => api<AgentMemoryDTO[]>(base), retry: false });
  const [editing, setEditing] = useState<string | null>(null);
  const [text, setText] = useState("");
  const canEdit = can("campaigns:edit");

  async function change(run: () => Promise<unknown>, done: string) {
    try {
      await run();
      toast.success(done);
      setEditing(null);
      await queryClient.invalidateQueries({ queryKey: key });
    } catch (err) {
      toastError(err);
    }
  }

  // Plans without the AI assistant get an error here; there is nothing to manage then.
  if (!list.data) return null;
  const items = [...list.data].sort((a, b) => Number(b.kind === "waiting") - Number(a.kind === "waiting"));

  return (
    <Card className="gap-0 py-0">
      <CardHeader className="border-b pt-5 pb-4">
        <CardTitle className="flex items-center gap-2">
          <Brain className="size-4 text-primary" /> What Ask AI remembers
        </CardTitle>
        <CardDescription>These questions are answered without AI tokens. Numbers are read fresh every time.</CardDescription>
      </CardHeader>
      {items.length === 0 ? (
        <EmptyState icon={Brain} title="Nothing remembered yet" description="It learns as people ask questions in Ask AI." />
      ) : (
        <ul className="max-h-[28rem] divide-y overflow-y-auto">
          {items.map((m) => (
            <li key={m.id} className="flex items-start gap-3 px-5 py-3 sm:px-6">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{m.question}</p>
                {editing === m.id ? (
                  <form
                    className="mt-2 flex flex-col items-start gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void change(() => api(`${base}/${m.id}`, { method: "PUT", body: { answer: text } }), "Saved");
                    }}
                  >
                    <Textarea value={text} onChange={(e) => setText(e.target.value.slice(0, 2500))} rows={3} aria-label="Answer" autoFocus />
                    <div className="flex gap-2">
                      <Button type="submit" size="xs" disabled={!text.trim()}>Save</Button>
                      <Button type="button" size="xs" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                    </div>
                  </form>
                ) : (
                  m.answer && <p className="mt-0.5 line-clamp-3 text-xs whitespace-pre-line text-muted-foreground">{m.answer}</p>
                )}
                <div className="mt-1.5 flex items-center gap-2 text-[11px] text-muted-foreground">
                  <Badge variant={m.kind === "waiting" ? "default" : "secondary"}>{KIND[m.kind]}</Badge>
                  <span>Used {m.hits} {m.hits === 1 ? "time" : "times"}</span>
                </div>
              </div>
              {canEdit && (
                <div className="flex shrink-0">
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`Edit answer: ${m.question}`}
                    onClick={() => {
                      setEditing(m.id);
                      setText(m.answer ?? "");
                    }}
                  >
                    <Pencil />
                  </Button>
                  <Button size="icon-sm" variant="ghost" aria-label={`Forget: ${m.question}`} onClick={() => void change(() => api(`${base}/${m.id}`, { method: "DELETE" }), "Forgotten")}>
                    <Trash2 />
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
