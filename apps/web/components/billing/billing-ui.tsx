"use client";

import { GST_STATES, EXPORT_PLACE, INVOICE_STATUS_LABELS, money, type InvoiceStatus } from "@ashniva/shared";
import { useState } from "react";
import { FormField } from "@/components/form-field";
import { NativeSelect } from "@/components/landing/native-select";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api";

const STATUS_VARIANT: Record<InvoiceStatus, "secondary" | "info" | "warning" | "success" | "destructive" | "outline"> = {
  DRAFT: "secondary",
  ISSUED: "info",
  PARTLY_PAID: "warning",
  PAID: "success",
  OVERDUE: "destructive",
  VOID: "outline",
};

export function InvoiceStatusBadge({ status }: { status: InvoiceStatus }) {
  return <Badge variant={STATUS_VARIANT[status]}>{INVOICE_STATUS_LABELS[status]}</Badge>;
}

/** Money with paise, for invoices. */
export const amount = (n: number | null | undefined, currency: string) => money(n ?? 0, currency, { decimals: 2 });

export const shortDay = (d: string | null) =>
  d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "—";

export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Per-field messages from a 422, keyed like the form's fields. */
export function useFieldErrors() {
  const [errors, setErrors] = useState<Record<string, string>>({});
  return {
    errors,
    clear: () => setErrors({}),
    take: (err: unknown) => {
      if (err instanceof ApiError && err.details) setErrors(Object.fromEntries(Object.entries(err.details).map(([k, v]) => [k, v[0] ?? ""])));
    },
    of: (k: string) => (errors[k] ? { message: errors[k] } : undefined),
  };
}

export function StateSelect({ id, value, onChange, allowExport = false }: { id: string; value: string; onChange: (v: string) => void; allowExport?: boolean }) {
  return (
    <NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Choose…</option>
      {Object.entries(GST_STATES)
        .sort((a, b) => a[1].localeCompare(b[1]))
        .map(([code, name]) => (
          <option key={code} value={code}>
            {name} ({code})
          </option>
        ))}
      {allowExport && <option value={EXPORT_PLACE}>Outside India (96)</option>}
    </NativeSelect>
  );
}

/** A labelled text input bound to one field of a form object. */
export function TextField<T extends Record<string, unknown>>({
  form,
  set,
  name,
  label,
  error,
  hint,
  type = "text",
  placeholder,
  className,
}: {
  form: T;
  set: (patch: Partial<T>) => void;
  name: keyof T & string;
  label: string;
  error?: { message?: string };
  hint?: React.ReactNode;
  type?: "text" | "email" | "number" | "date" | "month";
  placeholder?: string;
  className?: string;
}) {
  const v = form[name];
  return (
    <FormField id={`f-${name}`} label={label} error={error} hint={hint} className={className}>
      <Input
        id={`f-${name}`}
        type={type}
        inputMode={type === "number" ? "decimal" : undefined}
        step={type === "number" ? "any" : undefined}
        placeholder={placeholder}
        value={v == null ? "" : String(v)}
        aria-invalid={Boolean(error?.message) || undefined}
        onChange={(e) => set({ [name]: type === "number" ? (e.target.value === "" ? null : Number(e.target.value)) : e.target.value } as Partial<T>)}
      />
    </FormField>
  );
}
