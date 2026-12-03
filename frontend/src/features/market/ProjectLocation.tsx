/**
 * Location tab of a partner project (/listings/:projectGid?tab=location): where the partner is, how its
 * properties' rent, area and catchment compare with its federal state, its cluster and all partners, and the
 * rent-vs-catchment scatter with this partner highlighted. Embedded in the project detail page (no SubBar /
 * page title). Data: GET /partner-locations/projects/{gid} (see ./locations.ts).
 */
import { motion } from "framer-motion";
import { ArrowUpRight, Home, Layers, MapPin } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { ApiError } from "@/api/client";
import { CardHeader, EmptyState, ErrorState, Pagination, Skeleton, stagger, usePaged } from "@/components/ui";
import type { MessageKey } from "@/i18n/en";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/cn";
import { area, number, rate } from "@/lib/format";

import { AsanaPill, useAsanaText } from "../deals/partners/asana";
import { RentCatchmentScatter } from "./LocationCharts";
import { type Benchmark, orDash, type ProjectLocationData, type PropertyPoint, useLocFormat, useProjectLocation } from "./locations";

/* ---------- comparison helpers ---------- */

type MetricKey = "rent" | "area" | "pot10" | "cpm";
/** which direction is good for FITYES: low rent, large catchment; area is neutral */
type Better = "low" | "high" | null;

const METRICS: { key: MetricKey; better: Better; get: (b: Benchmark) => number | null; prop: (p: PropertyPoint) => number | null }[] = [
  { key: "rent", better: "low", get: (b) => b.rent_sqm_median, prop: (p) => p.rent_sqm },
  { key: "area", better: null, get: (b) => b.area_median, prop: (p) => p.area },
  { key: "pot10", better: "high", get: (b) => b.pot10_median, prop: (p) => p.pot10 },
  { key: "cpm", better: "low", get: (b) => b.cost_per_member_median, prop: (p) => p.cost_per_member },
];

/** Within ±2 % of the reference counts as "at the median". */
const TOLERANCE = 0.02;

/** "12 % below" chip: `value` compared with `ref`, tinted good / worse by the metric's direction. */
function Hint({ value, refValue, better, title }: { value: number | null; refValue: number | null; better: Better; title?: string }) {
  const { t } = useI18n();
  if (value == null || refValue == null || refValue === 0) return null;
  const diff = (value - refValue) / refValue;
  const flat = Math.abs(diff) < TOLERANCE;
  const good = !flat && better != null && (better === "low") === diff < 0;
  const bad = !flat && better != null && !good;
  const text = flat ? t("loc.p.atMedian") : t(diff > 0 ? "loc.p.above" : "loc.p.below", { v: rate(Math.abs(diff) * 100, 0) });
  return (
    <span title={title}
      className={cn(
        "inline-flex max-w-full shrink-0 items-center overflow-hidden rounded-full px-1.5 py-px text-[10.5px] font-medium whitespace-nowrap",
        good ? "bg-good-soft text-good-on" : bad ? "bg-warn-soft text-warn-on" : "bg-surface-muted text-ink-3",
      )}>
      {text}
    </span>
  );
}

/* ---------- where the partner is ---------- */

function Fact({ icon, label, value }: { icon: ReactNode; label: string; value: string | null }) {
  const { t } = useI18n();
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-xl bg-surface-muted/60 px-3 py-2.5">
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-brand-soft text-brand-text">{icon}</span>
      <div className="min-w-0">
        <dt className="truncate text-[11px] text-ink-3">{label}</dt>
        <dd className={cn("truncate text-sm font-medium", !value && "text-ink-3")} title={value ?? undefined}>{value ?? t("loc.notSet")}</dd>
      </div>
    </div>
  );
}

function marketLink(state: string | null, cluster: string | null) {
  if (state) return `/market?state=${encodeURIComponent(state)}`;
  if (cluster) return `/market?cluster=${encodeURIComponent(cluster)}`;
  return "/market";
}

function Where({ data }: { data: ProjectLocationData }) {
  const { t } = useI18n();
  const tx = useAsanaText();
  const { project, partner } = data;
  const linkLabel = project.state
    ? t("loc.p.openState", { v: tx(project.state) })
    : project.cluster ? t("loc.p.openCluster", { v: tx(project.cluster) }) : t("loc.p.openAll");
  return (
    <motion.section {...stagger(0)} className="card p-4 sm:p-5">
      <CardHeader
        title={t("loc.p.where")}
        subtitle={t("loc.p.whereSub")}
        action={
          <Link to={marketLink(project.state, project.cluster)} className="btn btn-ghost h-8 gap-1.5 px-2.5 text-xs">
            <MapPin size={13} /> {linkLabel} <ArrowUpRight size={13} />
          </Link>
        }
      />
      <dl className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
        <Fact icon={<Home size={15} />} label={t("loc.p.homeTown")} value={project.home_town} />
        <Fact icon={<MapPin size={15} />} label={t("loc.state")} value={project.state ? tx(project.state) : null} />
        <Fact icon={<Layers size={15} />} label={t("loc.cluster")} value={project.cluster ? tx(project.cluster) : null} />
      </dl>
      <p className="mt-3 text-xs text-ink-3">
        {t("loc.p.summary", { n: number(partner.properties), rent: number(partner.with_rent), signed: number(partner.signed), lost: number(partner.lost) })}
      </p>
    </motion.section>
  );
}

/* ---------- partner vs state / cluster / all ---------- */

interface Row {
  id: "partner" | "state" | "cluster" | "overall";
  label: string;
  caption: string;
  b: Benchmark;
}

function MetricCard({ metric, rows, i }: { metric: (typeof METRICS)[number]; rows: Row[]; i: number }) {
  const { t } = useI18n();
  const f = useLocFormat();
  const fmt = { rent: f.perSqm, area, pot10: number, cpm: f.eur2 }[metric.key];
  const values = rows.map((r) => metric.get(r.b));
  const max = Math.max(0, ...values.filter((v): v is number => v != null));
  const mine = values[0];
  return (
    <motion.div {...stagger(i)} className="min-w-0 rounded-2xl border border-line p-3.5">
      <div className="flex items-baseline justify-between gap-2">
        <p className="truncate text-sm font-medium">{t(`loc.p.metric.${metric.key}` as MessageKey)}</p>
        {metric.better && <p className="shrink-0 text-[10.5px] text-ink-3">{t(metric.better === "low" ? "loc.p.lowerBetter" : "loc.p.higherBetter")}</p>}
      </div>
      <ul className="mt-2.5 space-y-2">
        {rows.map((r, k) => {
          const v = values[k];
          const isMine = r.id === "partner";
          return (
            <li key={r.id} className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] items-center gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)]">
              <div className="min-w-0">
                <p className={cn("truncate text-xs", isMine ? "font-medium text-ink" : "text-ink-2")} title={r.label}>{r.label}</p>
                <p className="truncate text-[10.5px] text-ink-3" title={r.caption}>{r.caption}</p>
              </div>
              <div className="flex min-w-0 items-center gap-2">
                <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--track)]/60">
                  {v != null && max > 0 && (
                    <div className={cn("h-full rounded-full", isMine ? "bg-brand" : "bg-ink-3/45")} style={{ width: `${Math.max(2, (v / max) * 100)}%` }} />
                  )}
                </div>
                <span className={cn("tabular w-20 shrink-0 text-right text-xs", isMine ? "font-semibold" : "text-ink-2", v == null && "text-ink-3")}>
                  {orDash(v, fmt)}
                </span>
                <span className="hidden w-[5.5rem] shrink-0 justify-end sm:flex">
                  {!isMine && <Hint value={mine} refValue={v} better={metric.better} title={t("loc.p.hintTitle", { v: r.label })} />}
                </span>
              </div>
              {/* phones: the hint goes on its own line under the bar */}
              {!isMine && mine != null && v != null && (
                <div className="col-start-2 -mt-0.5 flex justify-end sm:hidden">
                  <Hint value={mine} refValue={v} better={metric.better} title={t("loc.p.hintTitle", { v: r.label })} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </motion.div>
  );
}

function Comparison({ data }: { data: ProjectLocationData }) {
  const { t } = useI18n();
  const tx = useAsanaText();
  const { project } = data;
  const rows: Row[] = [
    { id: "partner", label: t("loc.p.thisPartner"), caption: project.partner_name, b: data.partner },
    ...(data.state ? [{ id: "state" as const, label: tx(data.state.key ?? ""), caption: t("loc.p.groupCaption", { what: t("loc.state"), n: data.state.partners }), b: data.state }] : []),
    ...(data.cluster ? [{ id: "cluster" as const, label: tx(data.cluster.key ?? ""), caption: t("loc.p.groupCaption", { what: t("loc.cluster"), n: data.cluster.partners }), b: data.cluster }] : []),
    { id: "overall", label: t("loc.p.allPartners"), caption: t("loc.p.nPartners", { n: data.overall.partners }), b: data.overall },
  ];
  const missing = [!data.state && t("loc.state"), !data.cluster && t("loc.cluster")].filter(Boolean).join(", ");
  const noNumbers = METRICS.every((m) => m.key === "area" || m.get(data.partner) == null);

  return (
    <motion.section {...stagger(1)} className="card p-4 sm:p-5">
      <CardHeader title={t("loc.p.compare")} subtitle={t("loc.p.compareSub")} />
      {noNumbers && (
        <p className="mt-3 rounded-xl bg-surface-muted px-3 py-2 text-xs text-ink-2">
          <span className="font-medium text-ink">{t("loc.p.noNumbers")}</span> {t("loc.p.noNumbersBody")}
        </p>
      )}
      <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-2">
        {METRICS.map((m, k) => <MetricCard key={m.key} metric={m} rows={rows} i={2 + k} />)}
      </div>
      {missing && <p className="mt-3 text-[11px] text-ink-3">{t("loc.p.groupMissing", { v: missing })}</p>}
    </motion.section>
  );
}

/* ---------- this partner's properties ---------- */

function PropertyList({ data, i }: { data: ProjectLocationData; i: number }) {
  const { t } = useI18n();
  const tx = useAsanaText();
  const f = useLocFormat();
  const ref = data.state ?? data.overall;
  const refLabel = data.state?.key ? tx(data.state.key) : t("loc.p.allPartners");
  const { items, pager } = usePaged(data.points, { size: 10, resetKey: data.project.gid });
  const cols: { key: MetricKey; label: MessageKey; fmt: (n: number) => string }[] = [
    { key: "rent", label: "loc.p.col.rent", fmt: f.eur2 },
    { key: "area", label: "loc.p.col.area", fmt: number },
    { key: "pot10", label: "loc.p.col.pot10", fmt: number },
    { key: "cpm", label: "loc.p.col.cpm", fmt: f.eur2 },
  ];
  const metric = (k: MetricKey) => METRICS.find((m) => m.key === k)!;

  return (
    <motion.section {...stagger(i)} className="card min-w-0 overflow-hidden lg:col-span-2">
      <div className="p-4 pb-3 sm:p-5 sm:pb-3">
        <CardHeader title={t("loc.p.properties")} subtitle={t("loc.p.propertiesSub", { v: refLabel })} />
      </div>
      <ul className="divide-y divide-line border-t border-line">
        {items.map((p) => (
          <li key={p.gid} className="px-4 py-3 sm:px-5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium" title={p.name}>{p.name}</p>
                <p className="truncate text-[11px] text-ink-3">{p.city ?? t("loc.notSet")}</p>
              </div>
              {p.status && <AsanaPill color={p.status_color} className="max-w-[45%]" title={tx(p.status)}>{tx(p.status)}</AsanaPill>}
            </div>
            <dl className="mt-2 grid grid-cols-4 gap-2 text-[11px]">
              {cols.map((c) => {
                const v = metric(c.key).prop(p);
                return (
                  <div key={c.key} className="min-w-0">
                    <dt className="truncate text-ink-3">{t(c.label)}</dt>
                    <dd className={cn("tabular truncate font-medium", v == null ? "text-ink-3" : "text-ink-2")}>{orDash(v, c.fmt)}</dd>
                    {c.key !== "area" && (
                      <dd className="mt-0.5">
                        <Hint value={v} refValue={metric(c.key).get(ref)} better={metric(c.key).better} title={t("loc.p.propHintTitle", { v: refLabel })} />
                      </dd>
                    )}
                  </div>
                );
              })}
            </dl>
          </li>
        ))}
      </ul>
      <Pagination {...pager} />
    </motion.section>
  );
}

/* ---------- tab ---------- */

export function ProjectLocation({ projectGid }: { projectGid: string }) {
  const { t } = useI18n();
  const tx = useAsanaText();
  const q = useProjectLocation(projectGid);
  const data = q.data;

  if (q.isError) {
    const notFound = q.error instanceof ApiError && q.error.status === 404;
    return (
      <div className="card">
        {notFound ? (
          <EmptyState title={t("loc.p.notFound")} body={t("loc.p.notFoundBody")} />
        ) : (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        )}
      </div>
    );
  }
  if (!data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-36" />
        <Skeleton className="h-72" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
          <Skeleton className="h-80 lg:col-span-3" />
          <Skeleton className="h-80 lg:col-span-2" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Where data={data} />
      {data.points.length === 0 ? (
        <div className="card">
          <EmptyState
            title={t("loc.p.noProps")}
            body={t("loc.p.noPropsBody")}
            action={
              <Link to={marketLink(data.project.state, data.project.cluster)} className="btn btn-ghost mt-2">
                {data.project.state ? t("loc.p.openState", { v: tx(data.project.state) }) : t("loc.p.openAll")}
              </Link>
            }
          />
        </div>
      ) : (
        <>
          <Comparison data={data} />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
            <RentCatchmentScatter i={6} points={data.points} others={data.others} avgArea={data.overall.area_avg} />
            <PropertyList data={data} i={7} />
          </div>
        </>
      )}
    </div>
  );
}

