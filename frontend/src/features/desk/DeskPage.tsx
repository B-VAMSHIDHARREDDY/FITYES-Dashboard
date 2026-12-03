import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, ArrowUpRight, Building2, CalendarClock, CheckCircle2, FileSignature, Hourglass, ListTodo, MessageSquare, Users } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";

import { AnimatedNumber, Avatar, CardHeader, EmptyState, ErrorState, Pill, Segmented, Skeleton, stagger } from "@/components/ui";
import { SubBar } from "@/components/layout/SubBar";
import { AsanaDot, AsanaPill, asanaColor, useAsanaText } from "@/features/deals/partners/asana";
import { TaskDialog } from "@/features/deals/partners/TaskDialog";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/cn";
import { fullDate, longDate, number, relativeTime, shortDate } from "@/lib/format";
import { useAuth } from "@/providers/AuthProvider";

import { RentCard } from "./RentCard";
import { type AttentionRow, type FunnelStep, type OverviewPhase, type PartnerOverview, type UpcomingOpening, usePartnerOverview } from "./api";

const NO_VALUE = "__none__";
const PARTNER_ACTION = "Deine Aufgabe"; // Asana value of "Aktion nötig?"
const CHIPS = 6; // partner chips shown per phase before "+n more"

type OpenTask = (projectGid: string, gid: string) => void;

const boardLink = (params: Record<string, string | null | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) p.set(k, v);
  const qs = p.toString();
  return qs ? `/deals?${qs}` : "/deals";
};

/** Whole days from `from` to `to` (both "YYYY-MM-DD"). */
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

const VISIBLE_ROWS = 6; // list rows shown in a card; the rest scroll inside it

/** A list that is as tall as its first `rows` items and scrolls inside the card for the rest.
 *  Rows differ in height (wrapped text), so the cut-off is measured, and measured again on resize. */
function ScrollList({ className, rows = VISIBLE_ROWS, children }: { className?: string; rows?: number; children: ReactNode }) {
  const ref = useRef<HTMLUListElement>(null);
  const [maxHeight, setMaxHeight] = useState<number>();
  useLayoutEffect(() => {
    const list = ref.current;
    if (!list) return;
    const measure = () => {
      const last = list.children[rows - 1] as HTMLElement | undefined;
      // offsetTop is relative to the list (it is `relative`), gaps and dividers included
      setMaxHeight(list.children.length > rows && last ? last.offsetTop + last.offsetHeight + 1 : undefined);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(list);
    Array.from(list.children).slice(0, rows).forEach((c) => ro.observe(c));
    return () => ro.disconnect();
  }, [rows, children]);
  const scrolls = maxHeight !== undefined;
  return (
    <ul
      ref={ref}
      style={scrolls ? { maxHeight } : undefined}
      className={cn("relative", scrolls && "scrollbar-thin -mr-2 overflow-y-auto overscroll-contain pr-2", className)}
    >
      {children}
    </ul>
  );
}

/* ---------- KPI tiles ---------- */
function KpiTile({ i, icon, label, value, hint, to, alert }: {
  i: number;
  icon: ReactNode;
  label: string;
  value: number;
  hint: string;
  /** a route, or a click handler (e.g. scroll to a card on this page) */
  to: string | (() => void);
  alert?: boolean;
}) {
  const cls = "card group flex h-full w-full min-w-0 flex-col justify-between gap-3 p-4 text-left transition-[border-color,box-shadow] hover:border-ink-3 hover:shadow-md focus-visible:border-ink focus-visible:outline-none";
  const body = (
    <>
        <div className="flex min-w-0 items-center justify-between gap-2">
          <p className="line-clamp-2 text-xs leading-snug text-ink-3" title={label}>{label}</p>
          <span className={cn("grid size-7 shrink-0 place-items-center rounded-lg", alert ? "bg-bad-soft text-bad-on" : "bg-surface-muted text-ink-2")}>{icon}</span>
        </div>
        <AnimatedNumber value={value} format={number} className="text-[1.55rem] leading-none font-semibold tracking-tight" duration={0.9} />
        <p className="line-clamp-2 text-[11px] leading-snug text-ink-3" title={hint}>{hint}</p>
    </>
  );
  return (
    <motion.div {...stagger(i)} className="min-w-0">
      {typeof to === "string" ? <Link to={to} className={cls}>{body}</Link> : <button type="button" onClick={to} className={cls}>{body}</button>}
    </motion.div>
  );
}

function Kpis({ data }: { data: PartnerOverview }) {
  const { t, tn } = useI18n();
  const tx = useAsanaText();
  const k = data.kpis;
  return (
    <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <KpiTile i={0} icon={<Users size={14} />} label={t("ov.kpi.active")} value={k.active_partners} hint={t("ov.kpi.activeHint", { n: number(k.partners) })} to="/deals?group=partner" />
      <KpiTile i={1} icon={<ListTodo size={14} />} label={t("ov.kpi.open")} value={k.open_tasks} hint={t("ov.kpi.openHint", { n: number(k.due_this_week) })} to="/deals" />
      <KpiTile i={2} icon={<AlertTriangle size={14} />} label={t("ov.kpi.overdue")} value={k.overdue_tasks} hint={tn("ov.kpi.overdueHint", k.partners_overdue)} to={() => document.getElementById("attention")?.scrollIntoView({ behavior: "smooth", block: "start" })} alert={k.overdue_tasks > 0} />
      <KpiTile i={3} icon={<Hourglass size={14} />} label={t("ov.kpi.waiting")} value={k.waiting_on_partner} hint={t("ov.kpi.waitingHint", { value: tx(PARTNER_ACTION) })} to={boardLink({ group: "field:Aktion nötig?" })} />
      <KpiTile i={4} icon={<Building2 size={14} />} label={t("ov.kpi.pipeline")} value={k.properties_in_pipeline} hint={t("ov.kpi.pipelineHint", { n: number(k.properties) })} to="/listings" />
      <KpiTile i={5} icon={<FileSignature size={14} />} label={t("ov.kpi.signed")} value={k.signed_leases} hint={tn("ov.kpi.signedHint", k.upcoming_openings)} to="/listings" />
    </div>
  );
}

/* ---------- partners by phase ---------- */
function PhaseRow({ phase, max }: { phase: OverviewPhase; max: number }) {
  const { t } = useI18n();
  const tx = useAsanaText();
  const [all, setAll] = useState(false);
  const isNone = phase.value === NO_VALUE;
  const label = isNone ? t("ov.phases.none") : tx(phase.value);
  const shown = all ? phase.partners : phase.partners.slice(0, CHIPS);
  const more = phase.partners.length - shown.length;
  const hex = asanaColor(phase.color);
  return (
    <li className="min-w-0 py-2.5">
      <div className="flex min-w-0 items-center gap-2">
        <AsanaDot color={phase.color} className="size-2.5" />
        {isNone ? (
          <span className="min-w-0 truncate text-sm font-medium text-ink-2">{label}</span>
        ) : (
          <Link to={boardLink({ area: phase.value })} title={t("ov.phases.openArea", { area: label })} className="min-w-0 truncate text-sm font-medium hover:underline">
            {label}
          </Link>
        )}
        <div className="mx-1 hidden h-1.5 min-w-8 flex-1 overflow-hidden rounded-full bg-(--track)/60 min-[420px]:block">
          <motion.div
            className={cn("h-full rounded-full", !hex && "bg-ink-3")}
            style={hex ? { backgroundColor: hex } : undefined}
            initial={{ width: 0 }}
            animate={{ width: `${(phase.count / max) * 100}%` }}
            transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
          />
        </div>
        <span className="tabular ml-auto shrink-0 text-sm font-semibold min-[420px]:ml-0">{number(phase.count)}</span>
      </div>
      {phase.partners.length > 0 && (
        <div className="mt-1.5 flex min-w-0 flex-wrap gap-1.5 pl-4.5">
          {shown.map((p) => (
            <Link
              key={p.gid}
              to={boardLink({ partner: p.gid, area: isNone ? null : phase.value })}
              title={[p.partner_name, p.owner_name, p.overdue ? t("ov.phases.overdue", { n: p.overdue }) : null].filter(Boolean).join(" · ")}
              className="inline-flex max-w-full min-w-0 items-center gap-1 rounded-full border border-line px-2 py-0.5 text-[11px] text-ink-2 transition-colors hover:border-ink-3 hover:text-ink"
            >
              <span className="truncate">{p.partner_name}</span>
              {p.overdue > 0 && <span className="tabular shrink-0 rounded-full bg-bad-soft px-1 text-[10px] font-semibold text-bad-on">{p.overdue}</span>}
            </Link>
          ))}
          {(more > 0 || all) && phase.partners.length > CHIPS && (
            <button type="button" onClick={() => setAll((v) => !v)} className="rounded-full px-2 py-0.5 text-[11px] font-medium text-ink-3 hover:text-ink">
              {all ? t("ov.phases.less") : t("ov.phases.more", { n: more })}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function PhaseCard({ data }: { data: PartnerOverview }) {
  const { t } = useI18n();
  const phases = data.phases;
  const total = phases.reduce((s, p) => s + p.count, 0);
  const max = Math.max(...phases.map((p) => p.count), 1);
  return (
    <motion.section {...stagger(6)} className="card min-w-0 p-4 sm:p-5">
      <CardHeader
        title={t("ov.phases.title")}
        subtitle={t("ov.phases.sub")}
        action={<Link to="/deals" className="icon-btn" aria-label={t("ov.toBoard")} title={t("ov.toBoard")}><ArrowUpRight size={15} /></Link>}
      />
      {/* share of partners per phase, in journey order */}
      <div className="mt-4 flex h-2.5 overflow-hidden rounded-full bg-(--track)/60" aria-hidden>
        {phases.filter((p) => p.count > 0).map((p, i) => {
          const hex = asanaColor(p.color);
          return (
            <motion.span
              key={p.value}
              className={cn("h-full border-r-2 border-[var(--surface-solid)] last:border-r-0", !hex && "bg-ink-3")}
              style={hex ? { backgroundColor: hex } : undefined}
              initial={{ width: 0 }}
              animate={{ width: `${(p.count / Math.max(total, 1)) * 100}%` }}
              transition={{ delay: 0.1 + i * 0.05, duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
            />
          );
        })}
      </div>
      <ul className="mt-2 divide-y divide-line">
        {phases.map((p) => <PhaseRow key={p.value} phase={p} max={max} />)}
      </ul>
    </motion.section>
  );
}

/* ---------- property funnel ---------- */
function FunnelRow({ step, max }: { step: FunnelStep; max: number }) {
  const { t } = useI18n();
  const tx = useAsanaText();
  const hex = asanaColor(step.color);
  return (
    <li className={cn("min-w-0", step.count === 0 && "opacity-50")} title={t("ov.funnel.tip", { open: number(step.open), count: number(step.count) })}>
      <div className="mb-1 flex min-w-0 items-baseline justify-between gap-2 text-xs">
        <span className="min-w-0 truncate text-ink-2">{tx(step.value)}</span>
        <span className="shrink-0">
          {step.open > 0 && step.open !== step.count && <span className="mr-1.5 text-[11px] text-ink-3">{t("ov.funnel.open", { n: number(step.open) })}</span>}
          <span className="tabular font-semibold text-ink">{number(step.count)}</span>
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-(--track)/60">
        <motion.div
          className={cn("h-full rounded-full", !hex && "bg-ink-3")}
          style={hex ? { backgroundColor: hex } : undefined}
          initial={{ width: 0 }}
          animate={{ width: `${(step.count / max) * 100}%` }}
          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
        />
      </div>
    </li>
  );
}

function FunnelCard({ data }: { data: PartnerOverview }) {
  const { t } = useI18n();
  const steps = data.property_funnel;
  const max = Math.max(...steps.map((s) => s.count), 1);
  return (
    <motion.section {...stagger(7)} className="card min-w-0 p-4 sm:p-5">
      <CardHeader
        title={t("ov.funnel.title")}
        subtitle={t("ov.funnel.sub", { n: number(data.kpis.properties) })}
        action={<Link to="/listings" className="icon-btn" aria-label={t("ov.funnel.toListings")} title={t("ov.funnel.toListings")}><ArrowUpRight size={15} /></Link>}
      />
      {data.kpis.properties === 0 ? (
        <p className="py-10 text-center text-xs text-ink-3">{t("ov.funnel.empty")}</p>
      ) : (
        <ul className="mt-4 grid gap-2.5">
          {steps.map((s) => <FunnelRow key={s.value} step={s} max={max} />)}
        </ul>
      )}
    </motion.section>
  );
}

/* ---------- needs attention ---------- */
function AttentionItem({ row }: { row: AttentionRow }) {
  const { t } = useI18n();
  const tx = useAsanaText();
  return (
    <li>
      <Link to={boardLink({ partner: row.gid })} className="flex min-w-0 items-center gap-3 rounded-xl border border-line p-3 transition-colors hover:border-ink-3">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <p className="min-w-0 truncate text-sm font-medium">{row.partner_name}</p>
            {row.phase && <AsanaPill color={row.phase_color} className="shrink-0">{tx(row.phase)}</AsanaPill>}
          </div>
          <p className="mt-0.5 truncate text-[11px] text-ink-3">
            {[row.owner_name, row.oldest_due_on && t("ov.attention.since", { date: shortDate(row.oldest_due_on) }), row.waiting_on_partner > 0 && t("ov.attention.waiting", { n: row.waiting_on_partner })]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <Pill tone="bad" className="tabular shrink-0">{t("ov.attention.overdue", { n: number(row.overdue) })}</Pill>
      </Link>
    </li>
  );
}

function AttentionCard({ data }: { data: PartnerOverview }) {
  const { t, tn } = useI18n();
  const more = data.kpis.partners_overdue - data.attention.length;
  return (
    <motion.section id="attention" {...stagger(8)} className="card min-w-0 scroll-mt-24 p-4 sm:p-5">
      <CardHeader title={t("ov.attention.title")} subtitle={t("ov.attention.sub")} />
      {data.attention.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-10 text-center text-xs text-ink-3">
          <CheckCircle2 size={20} className="text-good" />
          {t("ov.attention.empty")}
        </div>
      ) : (
        <ScrollList className="mt-3 grid gap-2">
          {data.attention.map((r) => <AttentionItem key={r.gid} row={r} />)}
        </ScrollList>
      )}
      {more > 0 && <p className="mt-2 text-center text-[11px] text-ink-3">{tn("ov.attention.more", more)}</p>}
    </motion.section>
  );
}

/* ---------- upcoming openings ---------- */
function OpeningItem({ o, today, onOpen }: { o: UpcomingOpening; today: string; onOpen: OpenTask }) {
  const { t, tn, lang } = useI18n();
  const days = daysBetween(today, o.date);
  const d = new Date(`${o.date}T00:00:00`);
  return (
    <li>
      <button type="button" onClick={() => onOpen(o.project_gid, o.task_gid)} className="flex w-full min-w-0 items-center gap-3 rounded-xl border border-line p-2.5 text-left transition-colors hover:border-ink-3">
        <span className="grid w-12 shrink-0 place-items-center rounded-lg bg-brand-soft py-1.5 text-brand-text" title={longDate(o.date)}>
          <span className="tabular text-lg leading-none font-semibold">{d.getDate()}</span>
          <span className="text-[10px] uppercase">{d.toLocaleDateString(lang === "de" ? "de-DE" : "en-GB", { month: "short" })}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{o.partner_name}</span>
          <span className="block truncate text-[11px] text-ink-3">{o.address}</span>
        </span>
        <span className="shrink-0 text-[11px] text-ink-3">{days <= 0 ? t("ov.openings.today") : tn("ov.openings.in", days)}</span>
      </button>
    </li>
  );
}

function OpeningsCard({ data, onOpen }: { data: PartnerOverview; onOpen: OpenTask }) {
  const { t } = useI18n();
  return (
    <motion.section {...stagger(9)} className="card min-w-0 p-4 sm:p-5">
      <CardHeader title={t("ov.openings.title")} subtitle={t("ov.openings.sub")} />
      {data.openings.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-10 text-center text-xs text-ink-3">
          <CalendarClock size={20} />
          {t("ov.openings.empty")}
        </div>
      ) : (
        <ul className="mt-3 grid gap-2">
          {data.openings.map((o) => <OpeningItem key={o.project_gid + o.task_gid} o={o} today={data.today} onOpen={onOpen} />)}
        </ul>
      )}
    </motion.section>
  );
}

/* ---------- recent activity ---------- */
function ActivityCard({ data, onOpen }: { data: PartnerOverview; onOpen: OpenTask }) {
  const { t } = useI18n();
  const tx = useAsanaText();
  const [tab, setTab] = useState<"comments" | "completed">("comments");
  return (
    <motion.section {...stagger(10)} className="card min-w-0 p-4 sm:p-5">
      <CardHeader
        title={t("ov.activity.title")}
        subtitle={t("ov.activity.sub")}
        action={
          <Segmented
            layoutId="ov-activity"
            size="sm"
            value={tab}
            onChange={setTab}
            options={[
              { value: "comments", label: t("ov.activity.comments") },
              { value: "completed", label: t("ov.activity.completed") },
            ]}
          />
        }
      />
      {tab === "comments" ? (
        data.recent_comments.length === 0 ? (
          <p className="py-10 text-center text-xs text-ink-3">{t("ov.activity.noComments")}</p>
        ) : (
          <ScrollList className="mt-2 divide-y divide-line">
            {data.recent_comments.map((c) => (
              <li key={c.gid}>
                <button type="button" onClick={() => onOpen(c.project_gid, c.task_gid)} className="flex w-full min-w-0 gap-2.5 rounded-lg py-2.5 text-left transition-colors hover:bg-surface-muted/60">
                  <Avatar agent={{ name: c.author_name ?? "?", avatar_color: "" }} size={26} />
                  <span className="min-w-0 flex-1">
                    <span className="flex min-w-0 items-baseline gap-1.5 text-[11px] text-ink-3">
                      <span className="truncate font-medium text-ink-2">{c.author_name ?? t("ov.activity.unknown")}</span>
                      <span className="shrink-0">· {relativeTime(c.created_at)}</span>
                    </span>
                    <span className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-ink">{tx(c.text)}</span>
                    <span className="mt-0.5 block truncate text-[11px] text-ink-3">
                      {tx(c.task_name)} · {c.partner_name}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ScrollList>
        )
      ) : data.recently_completed.length === 0 ? (
        <p className="py-10 text-center text-xs text-ink-3">{t("ov.activity.noCompleted")}</p>
      ) : (
        <ScrollList className="mt-2 divide-y divide-line">
          {data.recently_completed.map((task) => (
            <li key={task.project_gid + task.gid}>
              <button type="button" onClick={() => onOpen(task.project_gid, task.gid)} className="flex w-full min-w-0 items-start gap-2.5 rounded-lg py-2.5 text-left transition-colors hover:bg-surface-muted/60">
                <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-good" />
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-[13px] leading-snug font-medium text-ink">{tx(task.name)}</span>
                  <span className="mt-1 flex min-w-0 flex-wrap items-center gap-1.5 text-[11px] text-ink-3">
                    {task.area && <AsanaPill color={task.area_color}>{tx(task.area)}</AsanaPill>}
                    <span className="truncate">{task.partner_name}</span>
                    <span className="shrink-0">· {relativeTime(task.completed_at)}</span>
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ScrollList>
      )}
      <Link to="/communications" className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-ink-3 hover:text-ink">
        <MessageSquare size={12} /> {t("ov.activity.all")}
      </Link>
    </motion.section>
  );
}

/* ---------- page ---------- */
function LoadingGrid() {
  return (
    <>
      <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-32" />)}
      </div>
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Skeleton className="h-80" />
        <Skeleton className="h-80" />
      </div>
      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-64" />)}
      </div>
    </>
  );
}

export default function DeskPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const { data, error, refetch } = usePartnerOverview();
  const { hash } = useLocation();
  // "/#attention" (the bell in the top bar) scrolls to that card once it is rendered.
  useEffect(() => {
    if (data && hash) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [data, hash]);
  const [params, setParams] = useSearchParams();
  const [taskProject, taskGid] = (params.get("task") ?? "").split(":");

  /** The open task lives in the URL (?task=<project>:<task>), like on the Deals board. */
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
  const openTask = useCallback<OpenTask>((projectGid, gid) => setTask(`${projectGid}:${gid}`), [setTask]);

  const hour = new Date().getHours();
  const greeting = t(hour < 12 ? "ov.morning" : hour < 18 ? "ov.afternoon" : "ov.evening");
  const firstName = user?.name.split(/\s+/)[0];

  return (
    <>
      <SubBar
        crumbs={[{ label: t("crumb.workspace"), to: "/" }, { label: t("nav.desk") }]}
        right={data?.last_synced_at ? <Pill className="shrink-0">{t("ov.synced", { time: relativeTime(data.last_synced_at) })}</Pill> : undefined}
      />

      <div className="mt-6 min-w-0">
        <h1 className="text-2xl font-medium tracking-tight sm:text-[2rem]">{firstName ? `${greeting}, ${firstName}` : greeting}</h1>
        <p className="mt-1 text-sm text-ink-3">{t("ov.subtitle", { date: fullDate(new Date()) })}</p>
      </div>

      {error ? (
        <div className="card mt-5"><ErrorState error={error} onRetry={() => void refetch()} /></div>
      ) : !data ? (
        <LoadingGrid />
      ) : data.kpis.partners === 0 ? (
        <div className="card mt-5">
          <EmptyState
            title={t("ov.empty.title")}
            body={t("ov.empty.body")}
            action={<Link to="/deals" className="btn btn-primary mt-2">{t("ov.empty.action")}</Link>}
          />
        </div>
      ) : (
        <>
          <Kpis data={data} />
          {/* `rent` is missing when the API is older than this page (not restarted yet) */}
          {data.rent && <RentCard data={data} onOpen={openTask} />}

          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]">
            <PhaseCard data={data} />
            <FunnelCard data={data} />
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            <AttentionCard data={data} />
            <OpeningsCard data={data} onOpen={openTask} />
            <div className="min-w-0 md:col-span-2 xl:col-span-1">
              <ActivityCard data={data} onOpen={openTask} />
            </div>
          </div>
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
