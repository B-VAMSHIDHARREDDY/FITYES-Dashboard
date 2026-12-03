import { motion } from "framer-motion";
import { ArrowDown, ArrowUp, Filter } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { CardHeader, Pagination, Segmented, stagger, usePaged } from "@/components/ui";
import type { MessageKey } from "@/i18n/en";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/cn";
import { number } from "@/lib/format";

import { useAsanaText } from "../deals/partners/asana";
import { type Locations, type LocationGroup, NO_VALUE, orDash, useLocFormat } from "./locations";

/** Region rows per page (the city breakdown gets long with real data); charts stay unpaged. */
const PAGE_SIZE = 10;
const PAGE_SIZES = [10, 25, 50] as const;

export type GroupBy = "state" | "cluster" | "city";

type SortKey = "key" | "partners" | "properties" | "signed" | "rent_sqm_avg" | "rent_sqm_median" | "area_avg" | "pot10_avg" | "cost_per_member";

const COLS: { key: SortKey; label: MessageKey; num: boolean }[] = [
  { key: "key", label: "loc.col.region", num: false },
  { key: "partners", label: "loc.col.partners", num: true },
  { key: "properties", label: "loc.col.properties", num: true },
  { key: "signed", label: "loc.col.signed", num: true },
  { key: "rent_sqm_avg", label: "loc.col.rentAvg", num: true },
  { key: "rent_sqm_median", label: "loc.col.rentMedian", num: true },
  { key: "area_avg", label: "loc.col.area", num: true },
  { key: "pot10_avg", label: "loc.col.pot10", num: true },
  { key: "cost_per_member", label: "loc.col.cpm", num: true },
];

/** Partner names linking to their board (first few, then "+n"). */
function PartnerLinks({ partners, max = 3 }: { partners: LocationGroup["partner_list"]; max?: number }) {
  const { t } = useI18n();
  if (partners.length === 0) return null;
  return (
    <span className="mt-1 flex min-w-0 flex-wrap gap-1">
      {partners.slice(0, max).map((p) => (
        <Link key={p.gid} to={`/deals?partner=${encodeURIComponent(p.gid)}`} title={t("loc.openBoard", { name: p.name })}
          className="max-w-40 truncate rounded-full border border-line px-1.5 py-px text-[10.5px] text-ink-2 hover:border-ink-3 hover:text-ink">
          {p.name}
        </Link>
      ))}
      {partners.length > max && (
        <span className="px-1 text-[10.5px] text-ink-3" title={partners.slice(max).map((p) => p.name).join(", ")}>
          {t("loc.morePartners", { n: partners.length - max })}
        </span>
      )}
    </span>
  );
}

export function LocationTable({ data, by, onBy, onFilter, i }: {
  data: Locations;
  by: GroupBy;
  onBy: (by: GroupBy) => void;
  /** filter the page to a state / cluster (not offered for cities) */
  onFilter: (by: "state" | "cluster", value: string) => void;
  i: number;
}) {
  const { t } = useI18n();
  const tx = useAsanaText();
  const f = useLocFormat();
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "partners", desc: true });

  const label = (g: LocationGroup) => (g.key ? (by === "city" ? g.key : tx(g.key)) : t("loc.notSet"));
  const groups = by === "state" ? data.by_state : by === "cluster" ? data.by_cluster : data.by_city;
  const rows = useMemo(() => {
    const dir = sort.desc ? -1 : 1;
    return [...groups].sort((a, b) => {
      if (sort.key === "key") return dir * (a.key ?? "￿").localeCompare(b.key ?? "￿");
      const va = a[sort.key];
      const vb = b[sort.key];
      if (va == null || vb == null) return va == null ? (vb == null ? 0 : 1) : -1; // missing always last
      return dir * (va - vb) || b.partners - a.partners;
    });
  }, [groups, sort]);
  // back to page 1 whenever the grouping, the filters (new data) or the sort change
  const { items: pageRows, pager } = usePaged(rows, { size: PAGE_SIZE, resetKey: rows });

  const toggle = (key: SortKey) => setSort((s) => (s.key === key ? { key, desc: !s.desc } : { key, desc: key !== "key" && key !== "rent_sqm_avg" && key !== "rent_sqm_median" && key !== "cost_per_member" }));
  const canFilter = by !== "city";
  const filterBtn = (g: LocationGroup) =>
    canFilter && (
      <button type="button" onClick={() => onFilter(by as "state" | "cluster", g.key ?? NO_VALUE)} title={t("loc.filterTo", { v: label(g) })}
        className="grid size-6 shrink-0 place-items-center rounded-full text-ink-3 hover:bg-surface-muted hover:text-ink">
        <Filter size={12} />
      </button>
    );

  return (
    <motion.section {...stagger(i)} className="card mt-4 overflow-hidden">
      <div className="p-4 pb-3 sm:p-5 sm:pb-3">
        <CardHeader
          title={t("loc.table")}
          subtitle={t("loc.tableSub")}
          action={
            <Segmented layoutId="loc-by" size="sm" value={by} onChange={onBy}
              options={(["state", "cluster", "city"] as const).map((v) => ({ value: v, label: t(`loc.by.${v}`) }))} />
          }
        />
      </div>

      {/* phones / small tablets: one card per region */}
      <ul className="divide-y divide-line border-t border-line md:hidden">
        {pageRows.map((g) => (
          <li key={g.key ?? NO_VALUE} className="px-4 py-3">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className={cn("truncate text-sm font-medium", !g.key && "text-ink-3")}>{label(g)}</p>
                <PartnerLinks partners={g.partner_list} max={2} />
              </div>
              <div className="shrink-0 text-right">
                <p className="tabular text-sm font-medium">{orDash(g.rent_sqm_avg, f.perSqm)}</p>
                <p className="tabular text-[11px] text-ink-3">{t("loc.col.rentMedian")} {orDash(g.rent_sqm_median, f.eur2)}</p>
              </div>
              {filterBtn(g)}
            </div>
            <dl className="mt-2 grid grid-cols-4 gap-2 text-[11px]">
              {([
                ["loc.col.partners", number(g.partners)],
                ["loc.col.properties", `${g.properties}${g.signed ? ` · ${g.signed}✓` : ""}`],
                ["loc.col.pot10", orDash(g.pot10_avg, f.compact)],
                ["loc.col.cpm", orDash(g.cost_per_member, f.eur2)],
              ] as const).map(([k, v]) => (
                <div key={k} className="min-w-0">
                  <dt className="truncate text-ink-3">{t(k)}</dt>
                  <dd className="tabular truncate font-medium text-ink-2">{v}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>

      <div className="scrollbar-thin hidden overflow-x-auto md:block">
        <table className="w-full min-w-215 text-sm">
          <thead>
            <tr className="border-y border-line text-left text-[11px] tracking-wide text-ink-3 uppercase">
              {COLS.map((c) => {
                const active = sort.key === c.key;
                return (
                  <th key={c.key} className={cn("px-4 py-2 font-medium first:pl-5 last:pr-5", c.num && "text-right")}
                    aria-sort={active ? (sort.desc ? "descending" : "ascending") : "none"}>
                    <button type="button" onClick={() => toggle(c.key)} title={t("loc.sortBy", { col: t(c.label) })}
                      className={cn("inline-flex items-center gap-1 uppercase hover:text-ink", active && "text-ink")}>
                      {t(c.label)}
                      {active && (sort.desc ? <ArrowDown size={11} /> : <ArrowUp size={11} />)}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {pageRows.map((g) => (
              <tr key={g.key ?? NO_VALUE} className="border-b border-line align-top transition-colors last:border-0 hover:bg-surface-muted/60">
                <td className="py-2.5 pr-4 pl-5">
                  <div className="flex items-center gap-1">
                    <span className={cn("font-medium", !g.key && "text-ink-3")}>{label(g)}</span>
                    {filterBtn(g)}
                  </div>
                  <PartnerLinks partners={g.partner_list} />
                </td>
                <td className="tabular px-4 py-2.5 text-right">{number(g.partners)}</td>
                <td className="tabular px-4 py-2.5 text-right">
                  {number(g.properties)}
                  {g.properties > 0 && g.with_rent < g.properties && <span className="block text-[11px] text-ink-3">{t("loc.tt.withRent")}: {g.with_rent}</span>}
                </td>
                <td className="tabular px-4 py-2.5 text-right">
                  {g.signed > 0 ? <span className="rounded-full bg-good-soft px-2 py-0.5 text-xs font-medium text-good-on">{g.signed}</span> : <span className="text-ink-3">0</span>}
                </td>
                <td className="tabular px-4 py-2.5 text-right font-medium">{orDash(g.rent_sqm_avg, f.eur2)}</td>
                <td className="tabular px-4 py-2.5 text-right">{orDash(g.rent_sqm_median, f.eur2)}</td>
                <td className="tabular px-4 py-2.5 text-right">{orDash(g.area_avg, number)}</td>
                <td className="tabular px-4 py-2.5 text-right">
                  {orDash(g.pot10_avg, number)}
                  {(g.pot7_avg != null || g.pot15_avg != null) && (
                    <span className="block text-[11px] text-ink-3" title={t("loc.col.pot")}>
                      {orDash(g.pot7_avg, f.compact)} / {orDash(g.pot15_avg, f.compact)}
                    </span>
                  )}
                </td>
                <td className="tabular py-2.5 pr-5 pl-4 text-right">{orDash(g.cost_per_member, f.eur2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination {...pager} sizes={PAGE_SIZES} />
    </motion.section>
  );
}
