import { motion } from "framer-motion";
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  type TooltipProps,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";

import { axisProps } from "@/components/charts/ChartTooltip";
import { CardHeader, EmptyState, stagger } from "@/components/ui";
import { useI18n } from "@/i18n/I18nProvider";
import { area, number } from "@/lib/format";

import { useAsanaText } from "../deals/partners/asana";
import { type LocationGroup, NO_VALUE, orDash, type PropertyPoint, useLocFormat } from "./locations";

/* ---------- shared bits ---------- */

/** Inverted tooltip surface, same look as the shared ChartTooltip (which formats labels as months). */
function TipBox({ title, sub, rows }: { title: string; sub?: string; rows: [string, string][] }) {
  return (
    <div className="max-w-64 rounded-xl bg-[var(--tooltip)] px-3 py-2 text-xs text-[var(--surface-solid)] shadow-xl">
      <p className="font-medium">{title}</p>
      {sub && <p className="mb-1 opacity-70">{sub}</p>}
      {rows.map(([k, v]) => (
        <div key={k} className="flex items-center gap-2">
          <span className="opacity-80">{k}</span>
          <span className="tabular ml-auto pl-3 font-semibold">{v}</span>
        </div>
      ))}
    </div>
  );
}

function ChartCard({ i, title, subtitle, legend, footer, className, children }: {
  i: number;
  title: string;
  subtitle: string;
  legend?: ReactNode;
  footer?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <motion.section {...stagger(i)} className={`card min-w-0 p-4 sm:p-5 ${className ?? ""}`}>
      <CardHeader title={title} subtitle={subtitle} />
      {legend && <div className="mt-3">{legend}</div>}
      <div className="mt-3">{children}</div>
      {footer && <p className="mt-2 text-[11px] text-ink-3">{footer}</p>}
    </motion.section>
  );
}

const shorten = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/* ---------- rent per m² by federal state ---------- */

export function RentByStateChart({ groups, median, selected, onSelect, i }: {
  groups: LocationGroup[];
  median: number | null;
  /** selected state filter (or "" / NO_VALUE) */
  selected: string;
  onSelect: (state: string) => void;
  i: number;
}) {
  const { t, lang } = useI18n();
  const tx = useAsanaText();
  const f = useLocFormat();
  const rows = groups
    .filter((g) => g.rent_sqm_avg != null)
    .map((g) => ({ ...g, id: g.key ?? NO_VALUE, label: g.key ? tx(g.key) : t("loc.notSet") }))
    .sort((a, b) => (b.rent_sqm_avg ?? 0) - (a.rent_sqm_avg ?? 0));

  return (
    <ChartCard i={i} title={t("loc.rentByState")} subtitle={t("loc.rentByStateSub")} className="lg:col-span-2">
      {rows.length === 0 ? (
        <EmptyState title={t("loc.noRent")} body={t("loc.noRentBody")} />
      ) : (
        <div style={{ height: Math.max(160, rows.length * 32 + 28) }}>
          <ResponsiveContainer key={lang} width="100%" height="100%">
            <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 12, left: 0, bottom: 0 }} barCategoryGap="22%">
              <CartesianGrid horizontal={false} stroke="var(--line)" />
              <XAxis type="number" {...axisProps} tickFormatter={(v: number) => f.eur2(v).replace(/[.,]00(?=\D|$)/, "")} domain={[0, "auto"]} />
              <YAxis type="category" dataKey="label" {...axisProps} width={112} interval={0} tickFormatter={(v: string) => shorten(v, 17)} />
              <Tooltip
                cursor={{ fill: "var(--line)" }}
                content={({ active, payload }: TooltipProps<number, string>) => {
                  const g = active ? (payload?.[0]?.payload as (typeof rows)[number] | undefined) : undefined;
                  if (!g) return null;
                  return (
                    <TipBox
                      title={g.label}
                      rows={[
                        [t("loc.tt.rentSqm"), orDash(g.rent_sqm_avg, f.perSqm)],
                        [t("loc.tt.rentMedian"), orDash(g.rent_sqm_median, f.perSqm)],
                        [t("loc.tt.withRent"), `${g.with_rent} / ${g.properties}`],
                        [t("loc.tt.cpm"), orDash(g.cost_per_member, f.eur2)],
                      ]}
                    />
                  );
                }}
              />
              {median != null && <ReferenceLine x={median} stroke="var(--ink-3)" strokeDasharray="4 4" />}
              <Bar
                dataKey="rent_sqm_avg"
                name={t("loc.tt.rentSqm")}
                radius={[0, 4, 4, 0]}
                className="cursor-pointer"
                onClick={(d: { id?: string }) => d.id && onSelect(d.id === selected ? "" : d.id)}
              >
                {rows.map((r) => (
                  <Cell key={r.id} fill="var(--chart-fill)" fillOpacity={selected && selected !== r.id ? 0.35 : 1}
                    stroke={selected === r.id ? "var(--chart-line)" : "none"} strokeWidth={1.5} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartCard>
  );
}

/* ---------- rent per m² vs 10-min potential ---------- */

type Dot = PropertyPoint & { x: number; y: number; z: number };

const SERIES = {
  signed: { fill: "var(--brand)", stroke: "var(--chart-line)", opacity: 1 },
  open: { fill: "var(--ink-2)", stroke: "var(--surface-solid)", opacity: 0.6 },
  lost: { fill: "transparent", stroke: "var(--ink-3)", opacity: 1 },
  // highlight mode (one partner against everyone else)
  mine: { fill: "var(--brand)", stroke: "var(--chart-line)", opacity: 1 },
  others: { fill: "var(--ink-3)", stroke: "var(--surface-solid)", opacity: 0.35 },
} as const;
type SeriesKey = keyof typeof SERIES;

function LegendDot({ kind, label }: { kind: SeriesKey; label: string }) {
  const s = SERIES[kind];
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-2">
      <span className="size-2.5 rounded-full border-[1.5px]" style={{ background: s.fill, borderColor: s.stroke, opacity: s.opacity }} />
      {label}
    </span>
  );
}

const median = (vs: number[]) => {
  const s = [...vs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length === 0 ? null : s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Rent per m² against the 10-min potential, one dot per property, quadrant lines at the medians of all plotted
 * properties. Default: dots coloured by lease status. With `others`, `points` are one partner's properties,
 * highlighted on top of every other partner's (greyed); tapping another partner's dot opens its location tab.
 */
export function RentCatchmentScatter({ points, others, avgArea, i, className = "lg:col-span-3" }: {
  points: PropertyPoint[];
  /** highlight mode: every other partner's properties, drawn greyed behind `points` */
  others?: PropertyPoint[];
  /** dot size for properties without an area */
  avgArea: number | null;
  i: number;
  className?: string;
}) {
  const { t, lang } = useI18n();
  const tx = useAsanaText();
  const f = useLocFormat();
  const navigate = useNavigate();
  const highlight = others != null;

  const toDots = (ps: PropertyPoint[]): Dot[] =>
    ps.filter((p) => p.rent_sqm != null && p.pot10 != null).map((p) => ({ ...p, x: p.pot10!, y: p.rent_sqm!, z: p.area ?? avgArea ?? 500 }));
  const dots = toDots(points);
  const back = highlight ? toDots(others) : [];
  const hidden = points.length - dots.length;
  const all = [...back, ...dots];
  const series: [SeriesKey, Dot[]][] = highlight
    ? [["others", back], ["mine", dots]]
    : [["open", dots.filter((d) => !d.signed && !d.lost)], ["lost", dots.filter((d) => d.lost)], ["signed", dots.filter((d) => d.signed)]];
  const legendKinds: SeriesKey[] = highlight ? ["mine", "others"] : ["signed", "open", "lost"];
  const medX = median(all.map((d) => d.x));
  const medY = median(all.map((d) => d.y));
  const open = (d: { payload?: Dot }) =>
    d.payload && navigate(`/listings/${encodeURIComponent(d.payload.project_gid)}${highlight ? "?tab=location" : ""}`);

  return (
    <ChartCard
      i={i}
      title={t("loc.scatter")}
      subtitle={t(highlight ? "loc.p.scatterSub" : "loc.scatterSub")}
      className={className}
      legend={all.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {legendKinds.map((k) => <LegendDot key={k} kind={k} label={t(`loc.legend.${k}`)} />)}
          <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-2">
            <span className="w-3 border-t border-dashed border-ink-3" /> {t(highlight ? "loc.legend.medianAll" : "loc.legend.median")}
          </span>
          <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-2">
            <span className="size-2.5 rounded-sm bg-brand/25" /> {t("loc.goodZone")}
          </span>
        </div>
      )}
      footer={hidden > 0 ? t(highlight ? "loc.p.scatterMissing" : "loc.scatterMissing", { n: hidden }) : undefined}
    >
      {all.length === 0 ? (
        <EmptyState title={t("loc.noPoints")} />
      ) : (
        <div className="h-72 sm:h-80">
          <ResponsiveContainer key={lang} width="100%" height="100%">
            <ScatterChart margin={{ top: 8, right: 12, left: 0, bottom: 14 }}>
              <CartesianGrid stroke="var(--line)" />
              <XAxis type="number" dataKey="x" name={t("loc.axis.pot10")} {...axisProps} tickFormatter={f.compact} domain={["auto", "auto"]}
                label={{ value: t("loc.axis.pot10"), position: "insideBottom", offset: -10, fill: "var(--ink-3)", fontSize: 11 }} />
              <YAxis type="number" dataKey="y" name={t("loc.tt.rentSqm")} {...axisProps} width={40} domain={["auto", "auto"]}
                tickFormatter={(v: number) => `${number(v)} €`} />
              <ZAxis type="number" dataKey="z" range={[40, 260]} />
              {/* good locations: below the median rent and right of the median catchment */}
              {medX != null && medY != null && (
                <ReferenceArea x1={medX} y2={medY} fill="var(--brand)" fillOpacity={0.16} stroke="none" ifOverflow="hidden" />
              )}
              {medX != null && <ReferenceLine x={medX} stroke="var(--ink-3)" strokeDasharray="4 4" />}
              {medY != null && <ReferenceLine y={medY} stroke="var(--ink-3)" strokeDasharray="4 4" />}
              <Tooltip
                cursor={{ strokeDasharray: "3 3", stroke: "var(--ink-3)" }}
                content={({ active, payload }: TooltipProps<number, string>) => {
                  const d = active ? (payload?.[0]?.payload as Dot | undefined) : undefined;
                  if (!d) return null;
                  return (
                    <TipBox
                      title={d.name}
                      sub={[d.partner_name, d.city, d.status ? tx(d.status) : null].filter(Boolean).join(" · ")}
                      rows={[
                        [t("loc.tt.rentSqm"), f.perSqm(d.y)],
                        [t("loc.tt.rent"), orDash(d.rent_month, f.eur2)],
                        [t("loc.tt.area"), orDash(d.area, area)],
                        [t("loc.tt.pot"), [d.pot7, d.pot10, d.pot15].map((v) => orDash(v, number)).join(" / ")],
                        [t("loc.tt.cpm"), orDash(d.cost_per_member, f.eur2)],
                      ]}
                    />
                  );
                }}
              />
              {series.map(([k, data]) => {
                const clickable = k !== "mine";
                return (
                  <Scatter key={k} data={data} name={t(`loc.legend.${k}`)} fill={SERIES[k].fill} stroke={SERIES[k].stroke}
                    strokeWidth={1.5} fillOpacity={SERIES[k].opacity} className={clickable ? "cursor-pointer" : undefined}
                    onClick={clickable ? open : undefined} isAnimationActive={false} />
                );
              })}
            </ScatterChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartCard>
  );
}
