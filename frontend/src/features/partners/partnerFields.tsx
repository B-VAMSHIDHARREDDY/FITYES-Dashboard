import { Check, Plus, X } from "lucide-react";
import { type FormEvent, type KeyboardEvent, useState } from "react";

import { useUpdatePartner } from "@/api/hooks";
import type { Partner } from "@/api/types";
import { DatePicker, todayIso } from "@/components/ui";
import { errorText } from "@/i18n/domain";
import type { MessageKey } from "@/i18n/en";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/cn";

/** The partner-list fields (shared by the list and the detail page). */
export type Field = "name" | "postal_code" | "city" | "street" | "email" | "invoice_paid_at";

// Same order as the Excel sheet: Name | PLZ | Ort | Straße | E-mail | Datum Rechnung bezahlt
export const COLS: { key: Field; label: MessageKey }[] = [
  { key: "name", label: "partners.col.name" },
  { key: "postal_code", label: "partners.col.plz" },
  { key: "city", label: "partners.col.city" },
  { key: "street", label: "partners.col.street" },
  { key: "email", label: "partners.col.email" },
  { key: "invoice_paid_at", label: "partners.col.paid" },
];

const UNKNOWN_NAME = "Unbekannt"; // placeholder the importer uses for a row without a name
export const today = todayIso; // local date, same as the picker

export const isFieldMissing = (p: Partner, f: Field) => !p[f] || (f === "name" && p.name === UNKNOWN_NAME);
export const isMissing = (p: Partner) => COLS.some((c) => isFieldMissing(p, c.key));
export const missingFields = (p: Partner) => COLS.filter((c) => isFieldMissing(p, c.key));

/** Client-side mirror of the API's PartnerUpdate rules, so mistakes show before saving. */
export function validate(field: Field, raw: string): MessageKey | null {
  const v = raw.trim();
  if (!v) return "partners.invalid.required";
  if (field === "postal_code" && !/^\d{4,5}$/.test(v)) return "partners.invalid.plz";
  if (field === "email" && !/^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/.test(v)) return "partners.invalid.email";
  if (field === "invoice_paid_at" && v > today()) return "partners.invalid.future";
  return null;
}

/** "missing · Add" chip that turns into an inline input; only rendered for missing values. */
export function MissingCell({ partner, field, onSaved }: { partner: Partner; field: Field; onSaved?: (saved: Partner) => void }) {
  const { t } = useI18n();
  const update = useUpdatePartner();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [touched, setTouched] = useState(false);
  const invalid = validate(field, value);

  const cancel = () => {
    setEditing(false);
    setValue("");
    setTouched(false);
    update.reset();
  };

  const commit = (v: string) => {
    setTouched(true);
    if (validate(field, v) || update.isPending) return;
    update.mutate(
      { id: partner.id, body: { [field]: v.trim() } },
      {
        onSuccess: (saved) => {
          onSaved?.(saved);
          cancel();
        },
      },
    );
  };
  const save = (e?: FormEvent) => {
    e?.preventDefault();
    commit(value);
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") cancel();
  };

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="inline-flex items-center gap-1 rounded-full border border-dashed border-[var(--track)] bg-warn-soft px-2 py-0.5 text-[11px] font-medium text-warn-on transition-colors hover:border-brand-text hover:text-brand-text"
        title={t("partners.add")}
      >
        <Plus size={11} strokeWidth={2.5} />
        {t("partners.missing")} · {t("partners.add")}
      </button>
    );
  }

  const error = touched && invalid ? t(invalid) : update.isError ? errorText(t, update.error) : null;
  return (
    <form onSubmit={save} className="max-w-full min-w-[150px]">
      <div className="flex items-center gap-1">
        {field === "invoice_paid_at" ? (
          // picking a day saves straight away; the calendar opens as soon as the cell is edited
          <DatePicker
            value={value}
            onChange={(v) => {
              setValue(v);
              if (v) commit(v);
            }}
            max={today()}
            autoOpen
            clearable={false}
            size="sm"
            ariaLabel={t("partners.col.paid")}
            className={cn("w-full min-w-0", error && "border-bad")}
          />
        ) : (
          <input
            autoFocus
            className={cn("field h-8 w-full min-w-0 px-2 text-xs", error && "border-bad")}
            type={field === "email" ? "email" : "text"}
            inputMode={field === "postal_code" ? "numeric" : undefined}
            maxLength={field === "postal_code" ? 5 : 200}
            placeholder={t(COLS.find((c) => c.key === field)!.label)}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onBlur={() => setTouched(true)}
            onKeyDown={onKey}
            disabled={update.isPending}
            aria-invalid={!!error}
          />
        )}
        <button type="submit" className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand text-brand-ink disabled:opacity-40"
          disabled={update.isPending} aria-label={t("partners.save")} title={t("partners.save")}>
          <Check size={14} strokeWidth={2.5} />
        </button>
        <button type="button" onClick={cancel} className="grid size-8 shrink-0 place-items-center rounded-lg border border-line text-ink-2 hover:text-ink"
          aria-label={t("common.cancel")} title={t("common.cancel")}>
          <X size={14} />
        </button>
      </div>
      {error && <p className="mt-1 text-[11px] text-bad">{error}</p>}
    </form>
  );
}
