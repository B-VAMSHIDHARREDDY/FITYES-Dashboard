/**
 * Rent (/rent): what the partners' studios cost (cold, service charges, warm, first year, vs. market) and what
 * the pipeline would add. Data: GET /partner-rent (see ./api.ts and backend/app/services/partner_rent.py).
 */
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, Info } from "lucide-react";
import { type ReactNode, useCallback, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { SubBar } from "@/components/layout/SubBar";
import { AnimatedNumber, CardHeader, EmptyState, ErrorState, Pill, Skeleton, stagger } from "@/components/ui";
import { TaskDialog } from "@/features/deals/partners/TaskDialog";
import type { MessageKey } from "@/i18n/en";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/cn";
import { area, decimal, money, moneyCents, number, pct } from "@/lib/format";

import { type LeadingCandidate, type PipelineStage, type RentData, type RentRow, useRent } from "./api";

type OpenTask = (row: RentRow) => void;

const dash = (n: number | null | undefined, fmt: (n: number) => string) => (n == null ? "—" : fmt(n));

/* ---------- KPI tiles ---------- */

function Kpi({ i, label, value, format, sub, strong }: {
  i: number; label: string; value: number | null; format: (n: number) => string; sub?: string; strong?: boolean;
}) {
  return (
    <motion.div {...stagger(i)} className={cn("card min-w-0 p-4", strong && "bg-brand-soft")}>
      <p className="truncate text-xs text-ink-3">{label}</p>
      <p className="mt-1 truncate text-2xl font-medium tracking-tight">
        {value == null ? <span className="text-ink-3">—</span> : <AnimatedNumber value={value} format={format} />}
      </p>
      {sub && <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-ink-3" title={sub}>{sub}</p>}
    </motion.div>
  );
}

function Kpis({ data }: { data: RentData }) {
  const { t } = useI18n();
  const s = data.signed;
  const perSqm = (n: number) => t("unit.perSqm", { v: moneyCents(n) });
  return (
    <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
      <Kpi i={1} strong label={t("rent.kpi.warm")} value={s.warm_month} format={money}
        sub={t("rent.kpi.warmSub", { cold: money(s.cold_month), service: money(s.service_month) })} />
      <Kpi i={2} label={t("rent.kpi.year")} value={s.warm_year} format={money}
        sub={t("rent.kpi.yearSub", { n: number(s.count), area: area(s.area_sqm) })} />
      <Kpi i={3} label={t("rent.kpi.sqm")} value={s.cold_sqm} format={perSqm}
        sub={t("rent.kpi.sqmSub", { warm: dash(s.warm_sqm, perSqm), market: dash(data.market.cold_sqm_median, perSqm) })} />
      <Kpi i={4} label={t("rent.kpi.year1")} value={s.year1_cost} format={money}
        sub={t("rent.kpi.year1Sub", { conv: money(s.conversion_costs), free: money(s.rent_free_value) })} />
      <Kpi i={5} label={t("rent.kpi.cpm")} value={s.cost_per_member} format={moneyCents} sub={t("rent.kpi.cpmSub")} />
      <Kpi i={6} label={t("rent.kpi.combined")} value={data.combined_warm_month} format={money}
        sub={t("rent.kpi.combinedSub", { v: money(data.pipeline.warm_month), n: number(data.pipeline.count) })} />
    </div>
  );
}

/* ---------- cells ---------- */

/** Rent per m² against the local market: green when cheaper, amber / red when clearly above. */
function MarketChip({ row }: { row: RentRow }) {
  const { t } = useI18n();
  if (row.vs_market == null || row.market_sqm == null) return <span className="text-xs text-ink-3">—</span>;
  const v = row.vs_market;
  const tone = v <= -0.05 ? "good" : v >= 0.1 ? "bad" : v >= 0.05 ? "warn" : "neutral";
  const market = moneyCents(row.market_sqm);
  const title = row.market_basis === "city" && row.city
    ? t("rent.market.city", { v: market, city: row.city })
    : t("rent.market.all", { v: market });
  const word = Math.abs(v) < 0.005 ? t("rent.market.at") : t(v < 0 ? "rent.market.below" : "rent.market.above");
  return (
    <span title={title} className="inline-flex">
      <Pill tone={tone} className="tabular">{pct(v * 100, 0)}</Pill>
      <span className="sr-only">{word}</span>
    </span>
  );
}

function PropertyCell({ row, extra }: { row: RentRow; extra?: ReactNode }) {
  return (
    <span className="block min-w-0">
      <span className="block truncate font-medium">{row.partner_name}</span>
      <span className="block truncate text-[11px] text-ink-3" title={row.address ?? undefined}>
        {row.address ?? "—"}
        {extra}
      </span>
    </span>
  );
}

function SqmCell({ row }: { row: RentRow }) {
  const { t } = useI18n();
  return (
    <>
      {dash(row.cold_sqm, moneyCents)}
      {row.warm_sqm != null && <span className="block text-[11px] text-ink-3">{t("rent.warmSqm", { v: moneyCents(row.warm_sqm) })}</span>}
    </>
  );
}

/* ---------- table (desktop) + cards (phones) ---------- */

interface Col<T> {
  key: string;
  label: MessageKey;
  num?: boolean;
  cell: (row: T) => ReactNode;
}

function RentTable<T extends RentRow>({ rows, cols, mobile, onOpen }: {
  rows: T[];
  cols: Col<T>[];
  /** the four figures shown under each row on phones */
  mobile: [MessageKey, (row: T) => ReactNode][];
  onOpen: OpenTask;
}) {
  const { t } = useI18n();
  return (
    <>
      <ul className="divide-y divide-line border-t border-line lg:hidden">
        {rows.map((r) => (
          <li key={`${r.project_gid}:${r.gid}`}>
            <button type="button" onClick={() => onOpen(r)} className="w-full px-4 py-3 text-left hover:bg-surface-muted/60">
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1 text-sm"><PropertyCell row={r} /></div>
                <div className="shrink-0 text-right">
                  <p className="tabular text-sm font-semibold">{dash(r.warm_month ?? r.cold_month, money)}</p>
                  <MarketChip row={r} />
                </div>
              </div>
              <dl className="mt-2 grid grid-cols-4 gap-2 text-[11px]">
                {mobile.map(([label, cell]) => (
                  <div key={label} className="min-w-0">
                    <dt className="truncate text-ink-3">{t(label)}</dt>
                    <dd className="tabular truncate font-medium text-ink-2">{cell(r)}</dd>
                  </div>
                ))}
              </dl>
            </button>
          </li>
        ))}
      </ul>

      <div className="scrollbar-thin hidden overflow-x-auto lg:block">
        <table className="w-full min-w-215 text-sm">
          <thead>
            <tr className="border-y border-line text-left text-[11px] tracking-wide text-ink-3 uppercase">
              {cols.map((c) => (
                <th key={c.key} className={cn("px-3 py-2 font-medium first:pl-5 last:pr-5", c.num && "text-right")}>{t(c.label)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.project_gid}:${r.gid}`} onClick={() => onOpen(r)}
                className="cursor-pointer border-b border-line align-top transition-colors last:border-0 hover:bg-surface-muted/60">
                {cols.map((c, ci) => (
                  <td key={c.key} className={cn("tabular px-3 py-2.5 first:pl-5 last:pr-5", c.num && "text-right", ci === 0 && "max-w-64")}>
                    {ci === 0 ? (
                      <button type="button" className="block w-full min-w-0 text-left" onClick={(e) => { e.stopPropagation(); onOpen(r); }}>
                        {c.cell(r)}
                      </button>
                    ) : c.cell(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/* ---------- signed leases ---------- */

function LeasesCard({ data, onOpen }: { data: RentData; onOpen: OpenTask }) {
  const { t } = useI18n();
  const missingService = data.signed.with_rent - data.signed.with_service;
  const cols: Col<RentRow>[] = [
    { key: "property", label: "rent.col.property", cell: (r) => <PropertyCell row={r} /> },
    { key: "area", label: "rent.col.area", num: true, cell: (r) => dash(r.area_sqm, area) },
    { key: "cold", label: "rent.col.cold", num: true, cell: (r) => dash(r.cold_month, money) },
    { key: "service", label: "rent.col.service", num: true, cell: (r) => dash(r.service_month, money) },
    { key: "warm", label: "rent.col.warm", num: true, cell: (r) => <span className="font-semibold">{dash(r.warm_month, money)}</span> },
    { key: "sqm", label: "rent.col.sqm", num: true, cell: (r) => <SqmCell row={r} /> },
    { key: "market", label: "rent.col.market", num: true, cell: (r) => <MarketChip row={r} /> },
    {
      key: "free", label: "rent.col.rentFree", num: true,
      cell: (r) => r.rent_free_months ? (
        <>
          {t("rent.months", { n: decimal(r.rent_free_months, r.rent_free_months % 1 ? 1 : 0) })}
          {r.rent_free_value != null && <span className="block text-[11px] text-ink-3">{money(r.rent_free_value)}</span>}
        </>
      ) : <span className="text-ink-3">—</span>,
    },
    {
      key: "conversion", label: "rent.col.conversion", num: true,
      cell: (r) => (
        <>
          {dash(r.conversion_costs, money)}
          {r.conversion_months != null && <span className="block text-[11px] text-ink-3">{t("rent.monthsOfRent", { n: decimal(r.conversion_months, 1) })}</span>}
        </>
      ),
    },
    { key: "year1", label: "rent.col.year1", num: true, cell: (r) => dash(r.year1_cost, money) },
  ];

  return (
    <motion.section {...stagger(7)} className="card min-w-0 overflow-hidden">
      <div className="p-4 pb-3 sm:p-5 sm:pb-3">
        <CardHeader title={t("rent.leases")} subtitle={t("rent.leasesSub")} />
      </div>
      {data.leases.length === 0 ? (
        <div className="border-t border-line"><EmptyState title={t("rent.noLeases")} body={t("rent.noLeasesBody")} /></div>
      ) : (
        <RentTable rows={data.leases} cols={cols} onOpen={onOpen} mobile={[
          ["rent.col.cold", (r) => dash(r.cold_month, money)],
          ["rent.col.sqm", (r) => dash(r.cold_sqm, moneyCents)],
          ["rent.col.conversion", (r) => dash(r.conversion_costs, money)],
          ["rent.col.year1", (r) => dash(r.year1_cost, money)],
        ]} />
      )}
      {missingService > 0 && (
        <p className="border-t border-line px-5 py-2.5 text-[11px] text-ink-3">{t("rent.serviceMissing", { n: number(missingService) })}</p>
      )}
    </motion.section>
  );
}

/* ---------- pipeline ---------- */

const STAGE_TONE: Record<PipelineStage, string> = {
  negotiation: "bg-brand",
  viewing: "bg-brand/60",
  search: "bg-brand/30",
};

function StagePill({ stage }: { stage: PipelineStage }) {
  const { t } = useI18n();
  return <Pill tone={stage === "negotiation" ? "brand" : "neutral"}>{t(`rent.stage.${stage}`)}</Pill>;
}

function PipelineCard({ data }: { data: RentData }) {
  const { t } = useI18n();
  const p = data.pipeline;
  const max = Math.max(...p.by_stage.map((s) => s.warm_month), 1);
  return (
    <motion.section {...stagger(8)} className="card min-w-0 p-4 sm:p-5">
      <CardHeader title={t("rent.pipeline")} subtitle={t("rent.pipelineSub")} />
      {p.partners === 0 ? (
        <p className="mt-4 rounded-xl border border-dashed border-line py-6 text-center text-xs text-ink-3">{t("rent.noPipeline")}</p>
      ) : (
        <>
          <div className="mt-4 rounded-2xl bg-brand-soft p-3.5">
            <p className="text-xs text-ink-3">{t("rent.pipelineTotal")}</p>
            <p className="tabular mt-1 text-2xl font-semibold tracking-tight"><AnimatedNumber value={p.warm_month} format={money} /></p>
            <p className="mt-0.5 text-[11px] text-ink-3">
              {t("rent.kpi.warmSub", { cold: money(p.cold_month), service: money(p.service_month) })}
              {p.cold_sqm != null && ` · ${t("unit.perSqm", { v: moneyCents(p.cold_sqm) })}`}
            </p>
          </div>

          <ul className="mt-4 grid gap-3">
            {p.by_stage.map((s) => (
              <li key={s.stage}>
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="font-medium">{t(`rent.stage.${s.stage}`)}
                    <span className="ml-1.5 text-xs font-normal text-ink-3">{t("rent.stage.partners", { n: number(s.partners) })}</span>
                  </span>
                  <span className="tabular font-medium">{s.partners ? money(s.warm_month) : "—"}</span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-muted">
                  <motion.div className={cn("h-full rounded-full", STAGE_TONE[s.stage])}
                    initial={{ width: 0 }} animate={{ width: `${(s.warm_month / max) * 100}%` }} transition={{ duration: 0.6, ease: "easeOut" }} />
                </div>
              </li>
            ))}
          </ul>

          <p className="mt-4 text-[11px] leading-relaxed text-ink-3">
            {t("rent.pipelineFacts", {
              partners: number(p.partners), candidates: number(p.candidates),
              min: dash(p.candidate_rent_min, money), max: dash(p.candidate_rent_max, money),
            })}
            {p.partners_without_rent > 0 && <><br />{t("rent.pipelineNoRent", { n: number(p.partners_without_rent) })}</>}
          </p>
        </>
      )}
    </motion.section>
  );
}

function LeadingCard({ data, onOpen }: { data: RentData; onOpen: OpenTask }) {
  const { t } = useI18n();
  if (data.leading.length === 0) return null;
  const candidates = (r: LeadingCandidate) => (r.candidates === 1 ? t("rent.oneCandidate") : t("rent.candidates", { n: number(r.candidates) }));
  const cols: Col<LeadingCandidate>[] = [
    { key: "property", label: "rent.col.leading", cell: (r) => <PropertyCell row={r} extra={` · ${candidates(r)}`} /> },
    { key: "stage", label: "rent.col.stage", cell: (r) => <StagePill stage={r.stage as PipelineStage} /> },
    { key: "area", label: "rent.col.area", num: true, cell: (r) => dash(r.area_sqm, area) },
    { key: "cold", label: "rent.col.cold", num: true, cell: (r) => dash(r.cold_month, money) },
    { key: "warm", label: "rent.col.warm", num: true, cell: (r) => <span className="font-semibold">{dash(r.warm_month, money)}</span> },
    { key: "sqm", label: "rent.col.sqm", num: true, cell: (r) => <SqmCell row={r} /> },
    { key: "market", label: "rent.col.market", num: true, cell: (r) => <MarketChip row={r} /> },
    { key: "year1", label: "rent.col.year1", num: true, cell: (r) => dash(r.year1_cost, money) },
  ];
  return (
    <motion.section {...stagger(9)} className="card mt-4 min-w-0 overflow-hidden">
      <div className="p-4 pb-3 sm:p-5 sm:pb-3">
        <CardHeader title={t("rent.leadingTitle")} subtitle={t("rent.leadingSub")} />
      </div>
      <RentTable rows={data.leading} cols={cols} onOpen={onOpen} mobile={[
        ["rent.col.stage", (r) => t(`rent.stage.${r.stage as PipelineStage}`)],
        ["rent.col.cold", (r) => dash(r.cold_month, money)],
        ["rent.col.sqm", (r) => dash(r.cold_sqm, moneyCents)],
        ["rent.col.year1", (r) => dash(r.year1_cost, money)],
      ]} />
    </motion.section>
  );
}

/* ---------- method + coverage ---------- */

const HOW: MessageKey[] = ["rent.how.warm", "rent.how.sqm", "rent.how.year1", "rent.how.rentFree", "rent.how.market", "rent.how.pipeline", "rent.how.missing"];

function HowCard({ data }: { data: RentData }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const c = data.coverage;
  return (
    <motion.section {...stagger(10)} className="card mt-4 min-w-0 p-4 sm:p-5">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-2 text-left">
        <Info size={15} className="shrink-0 text-ink-3" />
        <span className="flex-1 text-[15px] font-medium">{t("rent.howTitle")}</span>
        <ChevronDown size={16} className={cn("shrink-0 text-ink-3 transition-transform", open && "rotate-180")} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.ul initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
            className="grid gap-2 overflow-hidden text-sm text-ink-2">
            {HOW.map((k, i) => <li key={k} className={cn("flex gap-2", i === 0 && "mt-3")}><span className="text-ink-3">•</span>{t(k)}</li>)}
          </motion.ul>
        )}
      </AnimatePresence>
      <p className="mt-3 text-[11px] text-ink-3">
        {t("rent.coverage", { rent: number(c.with_rent), total: number(c.properties), service: number(c.with_service) })}
        {c.implausible > 0 && ` · ${t("rent.coverageImplausible", { n: number(c.implausible) })}`}
      </p>
    </motion.section>
  );
}

/* ---------- page ---------- */

export default function RentPage() {
  const { t } = useI18n();
  const { data, error, refetch } = useRent();
  const [params, setParams] = useSearchParams();
  const [taskProject, taskGid] = (params.get("task") ?? "").split(":");

  /** The open property lives in the URL (?task=<project>:<task>), like on the Overview. */
  const setTask = useCallback(
    (value: string | null) =>
      setParams((prev) => {
        const p = new URLSearchParams(prev);
        if (value) p.set("task", value);
        else p.delete("task");
        return p;
      }, { replace: true }),
    [setParams],
  );
  const openTask = useCallback<OpenTask>((r) => setTask(`${r.project_gid}:${r.gid}`), [setTask]);

  return (
    <>
      {/* not one of the Listings tabs: reached from the Rent card on the Overview */}
      <SubBar crumbs={[{ label: t("crumb.workspace"), to: "/" }, { label: t("nav.desk"), to: "/" }, { label: t("nav.rent") }]} />

      <div className="mt-6 min-w-0">
        <h1 className="text-2xl font-medium tracking-tight sm:text-[2rem]">{t("rent.title")}</h1>
        <p className="mt-1 text-sm text-ink-3">{t("rent.subtitle")}</p>
      </div>

      {error ? (
        <div className="card mt-5"><ErrorState error={error} onRetry={() => void refetch()} /></div>
      ) : !data ? (
        <>
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
            {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-24" />)}
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
            <Skeleton className="h-80" />
            <Skeleton className="h-80" />
          </div>
        </>
      ) : (
        <>
          <Kpis data={data} />
          <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
            <LeasesCard data={data} onOpen={openTask} />
            <PipelineCard data={data} />
          </div>
          <LeadingCard data={data} onOpen={openTask} />
          <HowCard data={data} />
        </>
      )}

      <AnimatePresence>
        {taskProject && taskGid && (
          <TaskDialog key={`${taskProject}:${taskGid}`} projectGid={taskProject} gid={taskGid} onClose={() => setTask(null)} />
        )}
      </AnimatePresence>
    </>
  );
}
