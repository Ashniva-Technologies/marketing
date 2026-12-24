"use client";

import {
  LOST_REASONS,
  LOST_REMARKS_MIN,
  RESPONSIBLE_AREAS,
  RESPONSIBLE_AREA_LABELS,
  lostReasonDef,
  lostReasonProblem,
} from "@ashniva/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

/**
 * Closing a lead as lost needs a reason: the document's "mandatory Lost Reason". Reasons are grouped by the area that
 * owns the failure, so the person sees where the loss will be counted. "Other" asks for remarks.
 */
export function LostReasonDialog({
  open,
  leadName,
  initialReason,
  initialRemarks,
  busy,
  confirmLabel = "Close as lost",
  onCancel,
  onConfirm,
}: {
  open: boolean;
  leadName: string;
  initialReason?: string | null;
  initialRemarks?: string | null;
  busy?: boolean;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: (reason: string, remarks: string | null) => void;
}) {
  const [reason, setReason] = useState<string>(initialReason ?? "");
  const [remarks, setRemarks] = useState(initialRemarks ?? "");
  const [touched, setTouched] = useState(false);
  const def = lostReasonDef(reason);
  const problem = lostReasonProblem(reason || null, remarks);
  const needsRemarks = !!def && "requiresRemarks" in def && !!def.requiresRemarks;

  const submit = () => {
    setTouched(true);
    if (problem) return;
    onConfirm(reason, remarks.trim() || null);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onCancel()}>
      <DialogContent className="sm:max-w-md" aria-describedby="lost-reason-help">
        <DialogHeader>
          <DialogTitle>Why was this lead lost?</DialogTitle>
          <DialogDescription id="lost-reason-help">
            {leadName}. A reason is required, so lost leads can be traced to pricing, sales, operations or the customer.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div role="radiogroup" aria-label="Lost reason" className="max-h-[46vh] space-y-3.5 overflow-y-auto pr-1">
            {RESPONSIBLE_AREAS.filter((area) => LOST_REASONS.some((r) => r.area === area)).map((area) => (
              <fieldset key={area} className="space-y-1.5">
                <legend className="mb-1 text-[0.6875rem] font-bold tracking-[0.08em] text-muted-foreground uppercase">{RESPONSIBLE_AREA_LABELS[area]}</legend>
                {LOST_REASONS.filter((r) => r.area === area).map((r) => (
                  <label
                    key={r.key}
                    className={cn(
                      "flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-sm transition-colors duration-200 has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/45",
                      reason === r.key ? "border-foreground bg-sunken font-semibold" : "border-border bg-card hover:bg-sunken/60",
                    )}
                  >
                    <input type="radio" name="lost-reason" value={r.key} checked={reason === r.key} onChange={() => setReason(r.key)} className="size-4 accent-[var(--primary)]" />
                    {r.label}
                  </label>
                ))}
              </fieldset>
            ))}
          </div>
          {needsRemarks && (
            <div className="space-y-1.5">
              <label htmlFor="lost-remarks" className="text-[0.8125rem] font-semibold text-muted-foreground">
                Remarks (at least {LOST_REMARKS_MIN} characters)
              </label>
              <Textarea id="lost-remarks" value={remarks} onChange={(e) => setRemarks(e.target.value)} rows={3} maxLength={500} aria-invalid={touched && !!problem} />
            </div>
          )}
          {touched && problem && (
            <p role="alert" className="text-sm text-destructive">
              {problem}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy || !!problem}>
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
