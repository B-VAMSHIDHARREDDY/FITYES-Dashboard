/**
 * Locations (/market): where FITYES partners are, what rent costs where and how big the catchment is —
 * to judge locations for new studios. Data: GET /partner-locations (Asana mirror, see ./locations.ts).
 */
import { motion } from "framer-motion";
import { MapPin } from "lucide-react";
import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";

import { useProjectSectionLinks } from "@/components/layout/projectSections";
import { SubBar } from "@/components/layout/SubBar";
import { AnimatedNumber, EmptyState, ErrorState, Segmented, Select, type SelectOption, Skeleton, stagger } from "@/components/ui";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/cn";
import { number } from "@/lib/format";

import { useAsanaText } from "../deals/partners/asana";
import { RentByStateChart, RentCatchmentScatter } from "./LocationCharts";
import { type GroupBy, LocationTable } from "./LocationTable";
import { type LocationTotals, NO_VALUE, orDash, useLocations, useLocFormat } from "./locations";

/* ---------- KPI tiles ---------- */

function Kpi({ i, label, value, format, sub }: { i: number; label: string; value: number | null; format: (n: number) => string; sub?: string }) {
  return (
    <motion.div {...stagger(i)} className="card min-w-0 p-4">
      <p className="truncate text-xs text-ink-3">{label}</p>
      <p className="mt-1 truncate text-2xl font-medium tracking-tight">
        {value == null ? <span className="text-ink-3">—</span> : <AnimatedNumber value={value} format={format} />}
      </p>
      {sub && <p className="mt-0.5 truncate text-[11px] text-ink-3" title={sub}>{sub}</p>}
    </motion.div>
  );
}

function Kpis({ totals }: { totals: LocationTotals }) {
  const { t } = useI18n();
  const f = useLocFormat();
  return (
    <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
      <Kpi i={2} label={t("loc.kpi.partners")} value={totals.partners} format={number} sub={t("loc.kpi.partnersSub", { n: totals.signed })} />
      <Kpi i={3} label={t("loc.kpi.properties")} value={totals.properties} format={number}
        sub={t("loc.kpi.propertiesSub", { n: totals.with_rent, lost: totals.lost })} />
      <Kpi i={4} label={t("loc.kpi.rent")} value={totals.rent_sqm_median} format={f.perSqm}
        sub={t("loc.kpi.rentSub", { v: orDash(totals.rent_sqm_avg, f.perSqm) })} />
      <Kpi i={5} label={t("loc.kpi.area")} value={totals.area_avg} format={(n) => `${number(n)} m²`} sub={t("loc.kpi.areaSub")} />
      <Kpi i={6} label={t("loc.kpi.pot10")} value={totals.pot10_avg} format={number}
        sub={t("loc.kpi.pot10Sub", { v: orDash(totals.pot10_median, number) })} />
      <Kpi i={7} label={t("loc.kpi.cpm")} value={totals.cost_per_member} format={f.eur2} sub={t("loc.kpi.cpmSub")} />
    </div>
  );
}

/* ---------- page ---------- */

export default function MarketPage() {
  const { t } = useI18n();
  const sections = useProjectSectionLinks();
  const tx = useAsanaText();
  const [params, setParams] = useSearchParams();
  const cluster = params.get("cluster") ?? "";
  const state = params.get("state") ?? "";
  const by = (["state", "cluster", "city"].includes(params.get("by") ?? "") ? params.get("by") : "state") as GroupBy;

  /** Filters live in the URL so a filtered view can be bookmarked and shared. */
  const patch = useCallback(
    (next: Record<string, string | null>) =>
      setParams((prev) => {
        const p = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(next)) {
          if (v) p.set(k, v);
          else p.delete(k);
        }
        return p;
      }, { replace: true }),
    [setParams],
  );

  // The cluster view feeds the state chart (so a selected state is still compared with the others);
  // with a state selected, KPIs, scatter and table use the narrower query.
  const wide = useLocations({ cluster: cluster || undefined });
  const narrow = useLocations({ cluster: cluster || undefined, state: state || undefined }, !!state);
  const q = state ? narrow : wide;
  const data = q.data;
  const base = wide.data;

  const label = (v: string | null) => (v ? tx(v) : t("loc.notSet"));
  const clusterOptions = [
    { value: "", label: t("loc.allClusters") },
    ...(base?.clusters ?? []).map((c) => ({ value: c.value ?? NO_VALUE, label: label(c.value) })),
  ];
  if (cluster && !clusterOptions.some((o) => o.value === cluster)) clusterOptions.push({ value: cluster, label: label(cluster === NO_VALUE ? null : cluster) });
  const stateOptions: SelectOption<string>[] = [
    { value: "", label: t("loc.allStates") },
    ...(base?.states ?? []).map((s) => ({ value: s.value ?? NO_VALUE, label: label(s.value), hint: number(s.partners) })),
  ];

  const noData = base && base.clusters.length === 0 && !cluster;
  const filtered = !!(cluster || state);
  const crumbs = [
    { label: t("crumb.workspace"), to: "/" },
    { label: t("nav.market"), to: filtered ? "/market" : undefined },
    ...(cluster ? [{ label: label(cluster === NO_VALUE ? null : cluster) }] : []),
    ...(state ? [{ label: label(state === NO_VALUE ? null : state) }] : []),
  ];

  return (
    <>
      <SubBar crumbs={crumbs} links={sections} />

      <div className="mt-6 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-medium tracking-tight sm:text-[2rem]">{t("loc.title")}</h1>
          <p className="mt-1 text-sm text-ink-3">
            {t("loc.subtitle", { partners: data ? number(data.totals.partners) : "…", properties: data ? number(data.totals.properties) : "…" })}
          </p>
        </div>
      </div>

      {!noData && (
        <motion.div {...stagger(1)} className="mt-4 flex flex-wrap items-center gap-2">
          <div className="min-w-0 max-w-full" aria-label={t("loc.cluster")}>
            <Segmented layoutId="loc-cluster" size="sm" value={cluster} onChange={(v) => patch({ cluster: v || null, state: null })} options={clusterOptions} />
          </div>
          <Select value={state} onChange={(v) => patch({ state: v || null })} options={stateOptions} ariaLabel={t("loc.state")}
            active={!!state} icon={<MapPin size={14} />} size="sm" className="w-full sm:w-60" />
          {filtered && (
            <button type="button" className="btn btn-ghost h-8 px-2.5 text-xs" onClick={() => patch({ cluster: null, state: null })}>
              {t("loc.reset")}
            </button>
          )}
        </motion.div>
      )}

      {q.isError ? (
        <div className="card mt-4"><ErrorState error={q.error} onRetry={() => void q.refetch()} /></div>
      ) : noData ? (
        <div className="card mt-4"><EmptyState title={t("loc.emptyTitle")} body={t("loc.emptyBody")} /></div>
      ) : !data || !base ? (
        <>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
            {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-24" />)}
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-5">
            <Skeleton className="h-80 lg:col-span-2" />
            <Skeleton className="h-80 lg:col-span-3" />
          </div>
          <Skeleton className="mt-4 h-64" />
        </>
      ) : data.totals.partners === 0 ? (
        <div className="card mt-4">
          <EmptyState title={t("loc.noMatch")} action={
            <button type="button" className="btn btn-ghost mt-2" onClick={() => patch({ cluster: null, state: null })}>{t("loc.reset")}</button>
          } />
        </div>
      ) : (
        <div className={cn("transition-opacity", q.isPlaceholderData && "opacity-60")}>
          <Kpis totals={data.totals} />
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-5">
            <RentByStateChart i={8} groups={base.by_state} median={base.totals.rent_sqm_median} selected={state}
              onSelect={(v) => patch({ state: v || null })} />
            <RentCatchmentScatter i={9} points={data.points} avgArea={data.totals.area_avg} />
          </div>
          <LocationTable i={10} data={data} by={by} onBy={(v) => patch({ by: v === "state" ? null : v })}
            onFilter={(kind, v) => patch(kind === "state" ? { state: v } : { cluster: v, state: null })} />
        </div>
      )}
    </>
  );
}
