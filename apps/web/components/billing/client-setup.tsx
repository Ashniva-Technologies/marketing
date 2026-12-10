"use client";

import {
  FEE_KINDS,
  FEE_KIND_LABELS,
  PERFORMANCE_UNITS,
  PERFORMANCE_UNIT_LABELS,
  TAX_MODES,
  TAX_MODE_LABELS,
  gstinProblem,
  type BillingOverviewDTO,
  type ClientBillingDTO,
  type ClientFeeDTO,
  type FeeKind,
  type PerformanceUnit,
  type TaxMode,
} from "@ashniva/shared";
import { Pencil, Plus, Receipt, Trash2 } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "@/components/app/states";
import { FormField } from "@/components/form-field";
import { NativeSelect } from "@/components/landing/native-select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SectionCard } from "@/components/ui/section-card";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { useBillingMutation } from "@/lib/billing-queries";
import { StateSelect, TextField, amount, shortDay, useFieldErrors } from "./billing-ui";

type ProfileForm = Omit<ClientBillingDTO, "configured" | "billingEmails"> & { billingEmails: string };

export function ClientSetupTab({ ws, data }: { ws: string; data: BillingOverviewDTO }) {
  return (
    <div className="space-y-6">
      <ProfileCard ws={ws} profile={data.profile} />
      {data.profile?.configured && <FeesCard ws={ws} fees={data.fees} currency={data.profile.currency} />}
    </div>
  );
}

function ProfileCard({ ws, profile }: { ws: string; profile: ClientBillingDTO | null }) {
  const init: ProfileForm = {
    legalName: profile?.legalName ?? "",
    gstin: profile?.gstin ?? "",
    addressLine1: profile?.addressLine1 ?? "",
    addressLine2: profile?.addressLine2 ?? "",
    city: profile?.city ?? "",
    postalCode: profile?.postalCode ?? "",
    stateCode: profile?.stateCode ?? "",
    country: profile?.country ?? "India",
    placeOfSupply: profile?.placeOfSupply ?? null,
    currency: profile?.currency ?? "INR",
    taxMode: profile?.taxMode ?? "GST",
    paymentTermsDays: profile?.paymentTermsDays ?? 15,
    billingEmails: profile?.billingEmails.join(", ") ?? "",
    contactName: profile?.contactName ?? "",
    contactPhone: profile?.contactPhone ?? "",
    autoDraft: profile?.autoDraft ?? true,
    draftDay: profile?.draftDay ?? 2,
    showInPortal: profile?.showInPortal ?? true,
    remindersEnabled: profile?.remindersEnabled ?? true,
    notes: profile?.notes ?? "",
  };
  const [f, setF] = useState<ProfileForm>(init);
  const set = (p: Partial<ProfileForm>) => setF((x) => ({ ...x, ...p }));
  const errs = useFieldErrors();
  const save = useBillingMutation(
    ws,
    () =>
      api(`/workspaces/${ws}/billing/profile`, {
        method: "PUT",
        body: {
          ...f,
          gstin: f.gstin || null,
          placeOfSupply: f.taxMode === "EXPORT_LUT" ? "96" : null,
          billingEmails: f.billingEmails.split(/[,\s]+/).filter(Boolean),
        },
      }),
    { success: "Billing details saved.", onSuccess: errs.clear },
  );
  const gstinHint = f.gstin ? gstinProblem(f.gstin) : null;
  const suggested = profile && !profile.configured;
  return (
    <SectionCard
      rise
      title="Client's billing details"
      description={suggested ? "Filled in from what you know about this client (onboarding). Check it and save." : "Who the invoices are made out to, and how they are worked out."}
    >
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined, { onError: errs.take });
        }}
      >
        <TextField form={f} set={set} name="legalName" label="Legal name" error={errs.of("legalName")} className="sm:col-span-2" />
        <TextField form={f} set={set} name="gstin" label="GSTIN (if registered)" error={errs.of("gstin") ?? (gstinHint ? { message: gstinHint } : undefined)} placeholder="27ABCDE1234F1Z5" />
        <FormField id="f-taxMode" label="Tax">
          <NativeSelect id="f-taxMode" value={f.taxMode} onChange={(e) => set({ taxMode: e.target.value as TaxMode })}>
            {TAX_MODES.map((m) => (
              <option key={m} value={m}>
                {TAX_MODE_LABELS[m]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <TextField form={f} set={set} name="addressLine1" label="Address" error={errs.of("addressLine1")} className="sm:col-span-2" />
        <TextField form={f} set={set} name="addressLine2" label="Address line 2" />
        <TextField form={f} set={set} name="city" label="City" error={errs.of("city")} />
        <FormField id="f-stateCode" label="State" error={errs.of("stateCode")} hint="Place of supply is the GSTIN's state for registered clients, else this state.">
          <StateSelect id="f-stateCode" value={f.stateCode} allowExport onChange={(v) => set({ stateCode: v })} />
        </FormField>
        <TextField form={f} set={set} name="postalCode" label="PIN code" />
        <TextField form={f} set={set} name="country" label="Country" />
        <TextField form={f} set={set} name="currency" label="Invoice currency" hint="3-letter code, e.g. INR or USD." />
        <TextField form={f} set={set} name="billingEmails" label="Billing emails" error={errs.of("billingEmails")} hint="Invoices and reminders go here. Separate with commas." className="sm:col-span-2" />
        <TextField form={f} set={set} name="contactName" label="Contact name" />
        <TextField form={f} set={set} name="contactPhone" label="Contact phone" />
        <TextField form={f} set={set} name="paymentTermsDays" label="Payment terms (days)" type="number" error={errs.of("paymentTermsDays")} />
        <TextField form={f} set={set} name="draftDay" label="Draft day of the month" type="number" error={errs.of("draftDay")} hint="Last month's invoice is drafted on this day (1–28)." />
        <div className="grid gap-3 sm:col-span-2 sm:grid-cols-3">
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={f.autoDraft} onCheckedChange={(v) => set({ autoDraft: v })} />
            Draft monthly
          </label>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={f.remindersEnabled} onCheckedChange={(v) => set({ remindersEnabled: v })} />
            Payment reminders
          </label>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={f.showInPortal} onCheckedChange={(v) => set({ showInPortal: v })} />
            Show invoices in the client portal
          </label>
        </div>
        <div className="sm:col-span-2">
          <Button type="submit" disabled={save.isPending} loading={save.isPending}>
            Save billing details
          </Button>
        </div>
      </form>
    </SectionCard>
  );
}

type FeeForm = {
  kind: FeeKind;
  label: string;
  amount: number | null;
  percent: number | null;
  minAmount: number | null;
  maxAmount: number | null;
  unit: PerformanceUnit;
  startDate: string;
  endDate: string;
  prorate: boolean;
  taxable: boolean;
  sacCode: string;
  active: boolean;
};

const DEFAULT_LABEL: Record<FeeKind, string> = {
  RETAINER: "Monthly retainer: ads management",
  SPEND_PERCENT: "Management fee on ad spend",
  PERFORMANCE: "Performance fee",
  ONE_TIME: "Account setup",
  PASS_THROUGH: "Ad spend (paid on your behalf)",
};

function describeFee(f: ClientFeeDTO, currency: string) {
  const m = (n: number | null) => amount(n ?? 0, currency);
  switch (f.kind) {
    case "RETAINER":
      return `${m(f.amount)} a month`;
    case "SPEND_PERCENT":
      return `${f.percent}% of ad spend${f.minAmount != null ? `, min ${m(f.minAmount)}` : ""}${f.maxAmount != null ? `, max ${m(f.maxAmount)}` : ""}`;
    case "PERFORMANCE":
      return `${m(f.amount)} per ${PERFORMANCE_UNIT_LABELS[f.unit ?? "QUALIFIED_LEAD"].one}`;
    case "ONE_TIME":
      return `${m(f.amount)} on ${shortDay(f.startDate)}${f.billedInvoiceId ? " · billed" : ""}`;
    case "PASS_THROUGH":
      return "Synced ad spend, at cost";
  }
}

function FeesCard({ ws, fees, currency }: { ws: string; fees: ClientFeeDTO[]; currency: string }) {
  const [editing, setEditing] = useState<ClientFeeDTO | "new" | null>(null);
  const remove = useBillingMutation(ws, (id: string) => api(`/workspaces/${ws}/billing/fees/${id}`, { method: "DELETE" }), { success: "Fee removed." });
  return (
    <SectionCard
      rise
      flush
      title="Fees"
      description="Combine any of these. Spend comes from synced ad accounts; leads count when marked Qualified or Won (spam never counts)."
      action={
        <Button size="sm" onClick={() => setEditing("new")}>
          <Plus />
          Add fee
        </Button>
      }
    >
      {fees.length === 0 ? (
        <EmptyState icon={Receipt} title="No fees yet" description="Add a retainer, a % of ad spend, a fee per lead or a one-time item." />
      ) : (
        <ul className="divide-y">
          {fees.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 font-semibold">
                  {f.label}
                  <Badge variant="secondary">{FEE_KIND_LABELS[f.kind]}</Badge>
                  {!f.active && <Badge variant="outline">Off</Badge>}
                  {!f.taxable && <Badge variant="outline">No GST</Badge>}
                </div>
                <p className="text-sm text-muted-foreground">
                  {describeFee(f, currency)}
                  {f.kind !== "ONE_TIME" && (f.startDate || f.endDate) ? ` · ${f.startDate ? `from ${shortDay(f.startDate)}` : ""}${f.endDate ? ` until ${shortDay(f.endDate)}` : ""}` : ""}
                  {f.kind !== "ONE_TIME" && f.prorate && (f.startDate || f.endDate) ? " · pro-rated" : ""}
                </p>
              </div>
              <Button variant="ghost" size="icon-sm" aria-label={`Edit ${f.label}`} onClick={() => setEditing(f)}>
                <Pencil />
              </Button>
              <Button variant="ghost" size="icon-sm" aria-label={`Remove ${f.label}`} onClick={() => confirm(`Remove “${f.label}”?`) && remove.mutate(f.id)}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {editing && <FeeDialog ws={ws} fee={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </SectionCard>
  );
}

function FeeDialog({ ws, fee, onClose }: { ws: string; fee: ClientFeeDTO | null; onClose: () => void }) {
  const [f, setF] = useState<FeeForm>({
    kind: fee?.kind ?? "RETAINER",
    label: fee?.label ?? DEFAULT_LABEL.RETAINER,
    amount: fee?.amount ?? null,
    percent: fee?.percent ?? null,
    minAmount: fee?.minAmount ?? null,
    maxAmount: fee?.maxAmount ?? null,
    unit: fee?.unit ?? "QUALIFIED_LEAD",
    startDate: fee?.startDate ?? "",
    endDate: fee?.endDate ?? "",
    prorate: fee?.prorate ?? true,
    taxable: fee?.taxable ?? true,
    sacCode: fee?.sacCode ?? "",
    active: fee?.active ?? true,
  });
  const set = (p: Partial<FeeForm>) => setF((x) => ({ ...x, ...p }));
  const errs = useFieldErrors();
  const save = useBillingMutation(
    ws,
    () =>
      api(fee ? `/workspaces/${ws}/billing/fees/${fee.id}` : `/workspaces/${ws}/billing/fees`, {
        method: fee ? "PUT" : "POST",
        body: { ...f, startDate: f.startDate || null, endDate: f.endDate || null, sacCode: f.sacCode || null },
      }),
    { success: fee ? "Fee saved." : "Fee added.", onSuccess: onClose },
  );
  const k = f.kind;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{fee ? "Edit fee" : "Add fee"}</DialogTitle>
          <DialogDescription>Changes apply to drafts made or rebuilt from now on; issued invoices never change.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="fee-kind" label="Type" className="sm:col-span-2">
            <NativeSelect
              id="fee-kind"
              value={k}
              disabled={Boolean(fee)}
              onChange={(e) => {
                const kind = e.target.value as FeeKind;
                set({ kind, label: f.label === DEFAULT_LABEL[k] || !f.label ? DEFAULT_LABEL[kind] : f.label, taxable: kind !== "PASS_THROUGH" });
              }}
            >
              {FEE_KINDS.map((x) => (
                <option key={x} value={x}>
                  {FEE_KIND_LABELS[x]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <TextField form={f} set={set} name="label" label="Line on the invoice" error={errs.of("label")} className="sm:col-span-2" />
          {(k === "RETAINER" || k === "ONE_TIME") && <TextField form={f} set={set} name="amount" label={k === "RETAINER" ? "Amount per month" : "Amount"} type="number" error={errs.of("amount")} />}
          {k === "PERFORMANCE" && (
            <>
              <FormField id="fee-unit" label="Charged per">
                <NativeSelect id="fee-unit" value={f.unit} onChange={(e) => set({ unit: e.target.value as PerformanceUnit })}>
                  {PERFORMANCE_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {PERFORMANCE_UNIT_LABELS[u].one} ({u === "WON_LEAD" ? "lead marked Won" : "Qualified or Won"})
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
              <TextField form={f} set={set} name="amount" label="Fee each" type="number" error={errs.of("amount")} />
            </>
          )}
          {k === "SPEND_PERCENT" && (
            <>
              <TextField form={f} set={set} name="percent" label="% of ad spend" type="number" error={errs.of("percent")} />
              <span />
              <TextField form={f} set={set} name="minAmount" label="Minimum a month (optional)" type="number" error={errs.of("minAmount")} />
              <TextField form={f} set={set} name="maxAmount" label="Maximum a month (optional)" type="number" error={errs.of("maxAmount")} />
            </>
          )}
          <TextField form={f} set={set} name="startDate" label={k === "ONE_TIME" ? "Bill on" : "Starts (optional)"} type="date" error={errs.of("startDate")} />
          {k !== "ONE_TIME" && <TextField form={f} set={set} name="endDate" label="Ends (optional)" type="date" error={errs.of("endDate")} />}
          <TextField form={f} set={set} name="sacCode" label="SAC (optional)" placeholder="Agency default" error={errs.of("sacCode")} />
          <div className="grid gap-2 sm:col-span-2">
            {k !== "ONE_TIME" && (
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={f.prorate} onCheckedChange={(v) => set({ prorate: v })} />
                Pro-rate a partial month (by days active)
              </label>
            )}
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={f.taxable} onCheckedChange={(v) => set({ taxable: v })} />
              Charge GST on it {k === "PASS_THROUGH" && <span className="text-muted-foreground">(usually off: paid as a pure agent)</span>}
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={f.active} onCheckedChange={(v) => set({ active: v })} />
              On
            </label>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={save.isPending} loading={save.isPending} onClick={() => save.mutate(undefined, { onError: errs.take })}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
