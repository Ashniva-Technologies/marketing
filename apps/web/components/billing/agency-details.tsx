"use client";

import { DEFAULT_REMINDER_DAYS, ROLE_INFO, gstinProblem, type AgencyBillingDTO, type Role } from "@ashniva/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ErrorState } from "@/components/app/states";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { billingKeys, useAgencyBilling, useBillingMutation, useCostRates } from "@/lib/billing-queries";
import { StateSelect, TextField, useFieldErrors } from "./billing-ui";

export function AgencyTab({ ws, orgId }: { ws: string; orgId: string }) {
  const agency = useAgencyBilling(orgId);
  if (agency.isError) return <ErrorState message="Couldn't load your agency's billing details." onRetry={() => agency.refetch()} />;
  if (!agency.data) return <Skeleton className="h-96 w-full" />;
  return (
    <div className="space-y-6">
      <AgencyForm ws={ws} orgId={orgId} a={agency.data} />
      <CostRates ws={ws} orgId={orgId} />
    </div>
  );
}

type Form = {
  legalName: string;
  gstin: string;
  pan: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  postalCode: string;
  stateCode: string;
  country: string;
  email: string;
  phone: string;
  currency: string;
  invoicePrefix: string;
  creditNotePrefix: string;
  defaultSac: string;
  gstRate: number;
  roundTotal: boolean;
  lutNumber: string;
  notes: string;
  terms: string;
  remindersEnabled: boolean;
  reminderDays: string;
  upiId: string;
};

function AgencyForm({ ws, orgId, a }: { ws: string; orgId: string; a: AgencyBillingDTO }) {
  const [f, setF] = useState<Form>({
    legalName: a.legalName,
    gstin: a.gstin ?? "",
    pan: a.pan ?? "",
    addressLine1: a.addressLine1,
    addressLine2: a.addressLine2 ?? "",
    city: a.city,
    postalCode: a.postalCode ?? "",
    stateCode: a.stateCode,
    country: a.country,
    email: a.email ?? "",
    phone: a.phone ?? "",
    currency: a.currency,
    invoicePrefix: a.invoicePrefix,
    creditNotePrefix: a.creditNotePrefix,
    defaultSac: a.defaultSac,
    gstRate: a.gstRate,
    roundTotal: a.roundTotal,
    lutNumber: a.lutNumber ?? "",
    notes: a.notes ?? "",
    terms: a.terms ?? "",
    remindersEnabled: a.remindersEnabled,
    reminderDays: (a.reminderDays.length ? a.reminderDays : DEFAULT_REMINDER_DAYS).join(", "),
    upiId: a.upiId ?? "",
  });
  const set = (p: Partial<Form>) => setF((x) => ({ ...x, ...p }));
  // Bank details are only sent when typed again (the saved account number never comes back to the browser).
  const [bankEdit, setBankEdit] = useState(!a.bank);
  const [bank, setBank] = useState({ accountName: a.bank?.accountName ?? "", accountNumber: "", ifsc: a.bank?.ifsc ?? "", bankName: a.bank?.bankName ?? "", branch: a.bank?.branch ?? "", swift: a.bank?.swift ?? "" });
  const [removeBank, setRemoveBank] = useState(false);
  const errs = useFieldErrors();
  const qc = useQueryClient();
  const save = useBillingMutation(
    ws,
    () =>
      api<AgencyBillingDTO>(`/orgs/${orgId}/client-billing/agency`, {
        method: "PUT",
        body: {
          ...f,
          gstin: f.gstin || null,
          pan: f.pan || null,
          reminderDays: f.reminderDays
            .split(/[,\s]+/)
            .filter(Boolean)
            .map(Number),
          upiId: f.upiId || null,
          bank: removeBank ? null : bankEdit && bank.accountNumber ? { ...bank, branch: bank.branch || null, swift: bank.swift || null } : undefined,
        },
      }),
    {
      success: "Agency details saved.",
      onSuccess: (r) => {
        errs.clear();
        qc.setQueryData(billingKeys.agency(orgId), r);
        setBankEdit(!r.bank);
        setRemoveBank(false);
        setBank((b) => ({ ...b, accountNumber: "" }));
      },
    },
  );
  const gstinHint = f.gstin ? gstinProblem(f.gstin) : null;
  return (
    <SectionCard rise title="Your agency's billing details" description="Printed on every invoice. Typed in by you; bank details are stored encrypted. Applies to all clients.">
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined, { onError: errs.take });
        }}
      >
        <TextField form={f} set={set} name="legalName" label="Legal name" error={errs.of("legalName")} className="sm:col-span-2" />
        <TextField form={f} set={set} name="gstin" label="GSTIN" error={errs.of("gstin") ?? (gstinHint ? { message: gstinHint } : undefined)} hint="Leave empty if you're not registered (bill clients with “No GST”)." />
        <TextField form={f} set={set} name="pan" label="PAN" error={errs.of("pan")} />
        <TextField form={f} set={set} name="addressLine1" label="Address" error={errs.of("addressLine1")} className="sm:col-span-2" />
        <TextField form={f} set={set} name="addressLine2" label="Address line 2" />
        <TextField form={f} set={set} name="city" label="City" error={errs.of("city")} />
        <FormField id="ag-state" label="State" error={errs.of("stateCode")} hint="Same state as the client → CGST + SGST; another state → IGST.">
          <StateSelect id="ag-state" value={f.stateCode} onChange={(v) => set({ stateCode: v })} />
        </FormField>
        <TextField form={f} set={set} name="postalCode" label="PIN code" />
        <TextField form={f} set={set} name="email" label="Billing email" type="email" error={errs.of("email")} />
        <TextField form={f} set={set} name="phone" label="Phone" />
        <TextField form={f} set={set} name="invoicePrefix" label="Invoice number prefix" error={errs.of("invoicePrefix")} hint={`Numbers look like ${f.invoicePrefix || "INV"}/26-27/0001 and restart each April.`} />
        <TextField form={f} set={set} name="creditNotePrefix" label="Credit note prefix" error={errs.of("creditNotePrefix")} />
        <TextField form={f} set={set} name="defaultSac" label="SAC" error={errs.of("defaultSac")} hint="998361: advertising services (GST 18%)." />
        <TextField form={f} set={set} name="gstRate" label="GST rate %" type="number" error={errs.of("gstRate")} />
        <TextField form={f} set={set} name="lutNumber" label="LUT number (exports without GST)" />
        <TextField form={f} set={set} name="currency" label="Currency for costs and profit" error={errs.of("currency")} />
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <Switch checked={f.roundTotal} onCheckedChange={(v) => set({ roundTotal: v })} />
          Round invoice totals to the nearest rupee
        </label>

        <div className="space-y-3 rounded-xl bg-muted/50 p-4 sm:col-span-2">
          <h3 className="type-section-title">How clients pay you</h3>
          <p className="text-sm text-muted-foreground">Shown on invoices, reminder emails and the client portal. Money goes straight to you; Ashniva never collects or moves it.</p>
          <TextField form={f} set={set} name="upiId" label="UPI ID" placeholder="agency@okhdfc" error={errs.of("upiId")} />
          {a.bank && !bankEdit ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2 text-sm">
              <span>
                {a.bank.bankName} · {a.bank.accountNumberMasked} · {a.bank.ifsc}
                {removeBank && <b className="ml-2 text-destructive">will be removed</b>}
              </span>
              <span className="flex gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setBankEdit(true)}>
                  Replace
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setRemoveBank((r) => !r)}>
                  {removeBank ? "Keep" : "Remove"}
                </Button>
              </span>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  ["accountName", "Account name"],
                  ["accountNumber", "Account number"],
                  ["ifsc", "IFSC"],
                  ["bankName", "Bank"],
                  ["branch", "Branch"],
                  ["swift", "SWIFT (foreign clients)"],
                ] as const
              ).map(([k, label]) => (
                <FormField key={k} id={`bank-${k}`} label={label} error={errs.of(`bank.${k}`)}>
                  <Input id={`bank-${k}`} autoComplete="off" value={bank[k]} onChange={(e) => setBank({ ...bank, [k]: e.target.value })} />
                </FormField>
              ))}
            </div>
          )}
        </div>

        <FormField id="ag-notes" label="Default note on invoices" className="sm:col-span-2">
          <Textarea id="ag-notes" rows={2} maxLength={1000} value={f.notes} onChange={(e) => set({ notes: e.target.value })} />
        </FormField>
        <FormField id="ag-terms" label="Terms" className="sm:col-span-2">
          <Textarea id="ag-terms" rows={3} maxLength={2000} value={f.terms} onChange={(e) => set({ terms: e.target.value })} placeholder="Payment due within 15 days. Interest at 18% p.a. on late payments." />
        </FormField>
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={f.remindersEnabled} onCheckedChange={(v) => set({ remindersEnabled: v })} />
          Email payment reminders
        </label>
        <TextField form={f} set={set} name="reminderDays" label="Reminder days" error={errs.of("reminderDays")} hint="Days from the due date: -3 = three days before, 7 = a week late." />
        <div className="sm:col-span-2">
          <Button type="submit" disabled={save.isPending} loading={save.isPending}>
            Save agency details
          </Button>
        </div>
      </form>
    </SectionCard>
  );
}

function CostRates({ ws, orgId }: { ws: string; orgId: string }) {
  const rates = useCostRates(orgId);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const save = useBillingMutation(
    ws,
    () =>
      api(`/orgs/${orgId}/client-billing/cost-rates`, {
        method: "PUT",
        body: { rates: Object.entries(edits).map(([userId, v]) => ({ userId, hourlyCost: v === "" ? null : Number(v) })) },
      }),
    {
      onSuccess: () => {
        toast.success("Cost rates saved.");
        setEdits({});
        void rates.refetch();
      },
    },
  );
  return (
    <SectionCard rise flush title="Team hourly cost" description="What an hour of each person costs the agency (salary and overheads). Used for profit per client; only owners and admins see it.">
      {!rates.data ? (
        <Skeleton className="m-5 h-24" />
      ) : (
        <>
          <ul className="divide-y">
            {rates.data.map((r) => (
              <li key={r.userId} className="flex flex-wrap items-center gap-3 px-5 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{r.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {r.email} · {ROLE_INFO[r.role as Role]?.label ?? r.role}
                  </div>
                </div>
                <Input
                  aria-label={`Hourly cost for ${r.name}`}
                  type="number"
                  step="any"
                  className="w-36 text-right"
                  placeholder="Not set"
                  value={edits[r.userId] ?? (r.hourlyCost == null ? "" : String(r.hourlyCost))}
                  onChange={(e) => setEdits({ ...edits, [r.userId]: e.target.value })}
                />
              </li>
            ))}
          </ul>
          <div className="px-5 py-3">
            <Button size="sm" disabled={!Object.keys(edits).length || save.isPending} loading={save.isPending} onClick={() => save.mutate(undefined)}>
              Save rates
            </Button>
            <span className="ml-3 text-xs text-muted-foreground">New rates apply to time logged from now on.</span>
          </div>
        </>
      )}
    </SectionCard>
  );
}
