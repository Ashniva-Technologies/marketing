"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useTemplateActions } from "@/lib/studio-extra-queries";
import { useEditor } from "./store";

/** Saves the dashboard as it is now (draft included) as a layout the whole organization can start new dashboards from. */
export function SaveTemplateDialog({ ws, open, onOpenChange, defaultName }: { ws: string; open: boolean; onOpenChange: (o: boolean) => void; defaultName: string }) {
  const actions = useTemplateActions(ws);
  const [name, setName] = useState(defaultName);
  const [description, setDescription] = useState("");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Save as template</DialogTitle>
          <DialogDescription>Everyone who can edit dashboards in your organization will find it under &ldquo;Your templates&rdquo;, in every workspace.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            actions.save.mutate(
              { name: name.trim(), description: description.trim() || null, doc: useEditor.getState().doc },
              { onSuccess: () => { toast.success("Template saved"); onOpenChange(false); }, onError: (err) => toast.error(err.message) },
            );
          }}
        >
          <label className="block space-y-1.5 text-sm font-medium">Name<Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></label>
          <label className="block space-y-1.5 text-sm font-medium">Description (optional)<Input value={description} maxLength={200} onChange={(e) => setDescription(e.target.value)} /></label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={!name.trim() || actions.save.isPending}>{actions.save.isPending ? "Saving…" : "Save template"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
