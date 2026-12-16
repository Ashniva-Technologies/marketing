"use client";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export const SHORTCUTS: { keys: string; does: string }[] = [
  { keys: "Tab", does: "Move between widgets" },
  { keys: "Arrow keys", does: "Move the selected widget one grid unit" },
  { keys: "Shift + Arrow keys", does: "Resize the selected widget" },
  { keys: "Delete", does: "Remove the selected widget (Undo in the toast)" },
  { keys: "⌘/Ctrl + D", does: "Duplicate the selected widget" },
  { keys: "⌘/Ctrl + C, ⌘/Ctrl + V", does: "Copy and paste a widget, also onto another page" },
  { keys: "⌘/Ctrl + Z, ⇧ + ⌘/Ctrl + Z", does: "Undo and redo" },
  { keys: "Esc", does: "Deselect" },
  { keys: "?", does: "Show this list" },
];

export function ShortcutsSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>Everything you can do with the mouse can be done from the keyboard.</DialogDescription>
        </DialogHeader>
        <dl className="divide-y text-sm">
          {SHORTCUTS.map((s) => (
            <div key={s.keys} className="flex items-center justify-between gap-4 py-2">
              <dt className="text-muted-foreground">{s.does}</dt>
              <dd><kbd className="kbd">{s.keys}</kbd></dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}
