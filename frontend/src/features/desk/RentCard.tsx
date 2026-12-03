import { motion } from "framer-motion";
import { ArrowUpRight, Euro } from "lucide-react";
import { Link } from "react-router-dom";

import { CardHeader, stagger } from "@/components/ui";
import { useI18n } from "@/i18n/I18nProvider";
import { area, money, moneyCents, number } from "@/lib/format";

import type { PartnerOverview } from "./api";

type OpenTask = (projectGid: string, gid: string) => void;

function Stat({ label, value, hint, strong }: { label: string; value: string; hint?: string; strong?: boolean }) {
  return (
    <div className={strong ? "rounded-2xl bg-brand-soft p-3.5" : "rounded-2xl border border-line p-3.5"}>
      <p className="text-xs leading-snug text-ink-3">{label}</p>
      <p className="tabular mt-1 text-xl font-semibold tracking-tight">{value}</p>
      {hint && <p className="mt-0.5 text-[11px] leading-snug text-ink-3">{hint}</p>}
    </div>
  );
}

/**
 * Rent: what the partners pay (signed leases = their studios) and what the spaces still being worked on
 * would cost. All base rent (Kaltmiete) in EUR from the property cards in Asana.
 */
export function RentCard({ data, onOpen }: { data: PartnerOverview; onOpen: OpenTask }) {
  const { t } = useI18n();
  const r = data.rent;
  if (!r) return null;
  const perSqm = (v: number | null) => (v == null ? "—" : `${moneyCents(v)}/m²`);

  return (
    <motion.section {...stagger(6)} className="card mt-4 min-w-0 p-4 sm:p-5">
      <CardHeader
        title={<span className="inline-flex items-center gap-2"><Euro size={15} /> {t("ov.rent.title")}</span>}
        subtitle={t("ov.rent.sub")}
        action={<Link to="/rent" className="icon-btn" aria-label={t("ov.rent.toProperties")} title={t("ov.rent.toProperties")}><ArrowUpRight size={15} /></Link>}
      />

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <Stat strong label={t("ov.rent.signedMonthly")} value={money(r.signed_monthly)}
            hint={t("ov.rent.signedHint", { n: number(r.signed_with_rent), year: money(r.signed_yearly) })} />
          <Stat label={t("ov.rent.signedPerSqm")} value={perSqm(r.signed_price_per_sqm)}
            hint={r.signed_area_sqm ? t("ov.rent.areaHint", { area: area(r.signed_area_sqm) }) : undefined} />
          <Stat label={t("ov.rent.pipelineMonthly")} value={money(r.pipeline_monthly)}
            hint={t("ov.rent.pipelineHint", { n: number(r.pipeline_with_rent), sqm: perSqm(r.pipeline_price_per_sqm) })} />
          <Stat label={t("ov.rent.negotiationMonthly")} value={money(r.negotiation_monthly)}
            hint={t("ov.rent.negotiationHint", { n: number(r.negotiation_count) })} />
          <Stat label={t("ov.rent.conversion")} value={money(r.signed_conversion_costs)} hint={t("ov.rent.conversionHint")} />
          <Stat label={t("ov.rent.rentFree")} value={number(r.signed_rent_free_months)} hint={t("ov.rent.rentFreeHint")} />
        </div>

        <div className="min-w-0">
          <p className="label mb-2">{t("ov.rent.leases")}</p>
          {r.leases.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line py-6 text-center text-xs text-ink-3">{t("ov.rent.noLeases")}</p>
          ) : (
            <ul className="grid gap-1.5">
              {r.leases.map((l) => (
                <li key={`${l.project_gid}:${l.gid}`}>
                  <button
                    type="button"
                    onClick={() => onOpen(l.project_gid, l.gid)}
                    className="flex w-full min-w-0 items-center gap-3 rounded-xl border border-line px-3 py-2 text-left hover:border-ink-3"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{l.partner_name}</span>
                      <span className="block truncate text-[11px] text-ink-3">
                        {l.address ?? "—"}
                        {l.area_sqm ? ` · ${area(l.area_sqm)}` : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="tabular block text-sm font-semibold">{t("ov.rent.perMonth", { v: money(l.rent_month) })}</span>
                      <span className="tabular block text-[11px] text-ink-3">{perSqm(l.price_per_sqm)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </motion.section>
  );
}
