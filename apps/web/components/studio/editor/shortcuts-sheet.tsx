"use client";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** Each entry of `mac` / `win` is one key combination; they get their own cap so none run together. */
export const SHORTCUTS: { mac: string[]; win: string[]; does: string }[] = [
  { does: "Move between widgets", mac: ["Tab"], win: ["Tab"] },
  { does: "Move the selected widget one grid unit", mac: ["Arrow keys"], win: ["Arrow keys"] },
  { does: "Resize the selected widget", mac: ["⇧ + Arrows"], win: ["Shift + Arrows"] },
  { does: "Remove the selected widget (Undo in the toast)", mac: ["Delete"], win: ["Delete"] },
  { does: "Duplicate the selected widget", mac: ["⌘ + D"], win: ["Ctrl + D"] },
  { does: "Copy and paste a widget, also onto another page", mac: ["⌘ + C", "⌘ + V"], win: ["Ctrl + C", "Ctrl + V"] },
  { does: "Undo and redo", mac: ["⌘ + Z", "⇧ + ⌘ + Z"], win: ["Ctrl + Z", "Shift + Ctrl + Z"] },
  { does: "Deselect", mac: ["Esc"], win: ["Esc"] },
  { does: "Show this list", mac: ["?"], win: ["?"] },
];

function Keys({ combos }: { combos: string[] }) {
  return (
    <span className="flex flex-col items-start gap-1">
      {combos.map((c) => <kbd key={c} className="kbd whitespace-nowrap">{c}</kbd>)}
    </span>
  );
}

export function ShortcutsSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>Everything you can do with the mouse can be done from the keyboard.</DialogDescription>
        </DialogHeader>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-xs font-semibold text-muted-foreground">
              <th scope="col" className="py-2 text-left">Action</th>
              <th scope="col" className="px-2 py-2 text-left">Mac</th>
              <th scope="col" className="py-2 text-left">Windows</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {SHORTCUTS.map((s) => (
              <tr key={s.does}>
                <th scope="row" className="py-2 pr-2 text-left font-normal text-muted-foreground">{s.does}</th>
                <td className="px-2 py-2"><Keys combos={s.mac} /></td>
                <td className="py-2"><Keys combos={s.win} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </DialogContent>
    </Dialog>
  );
}
