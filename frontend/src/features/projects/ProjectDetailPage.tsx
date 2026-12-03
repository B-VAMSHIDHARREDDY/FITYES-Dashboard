import { motion } from "framer-motion";
import { ArrowLeft, Building2, CalendarDays, ExternalLink, FolderKanban, MapPin, MessagesSquare, UserRound } from "lucide-react";
import { type ReactNode, useCallback } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";

import { ApiError } from "@/api/client";
import { SubBar } from "@/components/layout/SubBar";
import { AnimatedNumber, Avatar, EmptyState, ErrorState, Skeleton } from "@/components/ui";
import { CommsInbox } from "@/features/comms/CommsInbox";
import { useAsanaText } from "@/features/deals/partners/asana";
import { PartnerBoard } from "@/features/deals/partners/PartnerBoard";
import { Kpi, PropertyList } from "@/features/listings/PropertyList";
import { ProjectLocation } from "@/features/market/ProjectLocation";
import type { MessageKey } from "@/i18n/en";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/cn";
import { longDate, money, moneyCents, number, relativeTime } from "@/lib/format";

import { type ProjectDetail, usePartnerProject } from "./api";
import { PhasePill } from "./ProjectCard";

type Tab = "properties" | "deals" | "comms" | "location";
const TABS: Tab[] = ["properties", "deals", "comms", "location"];
const TAB_LABEL: Record<Tab, MessageKey> = {
  properties: "proj.tab.properties",
  deals: "proj.tab.deals",
  comms: "proj.tab.comms",
  location: "proj.tab.location",
};
const TAB_ICON: Record<Tab, typeof Building2> = { properties: Building2, deals: FolderKanban, comms: MessagesSquare, location: MapPin };

/** Portfolio columns already shown in the header, so the field list doesn't repeat them. */
const SHOWN_FIELDS = new Set(["Wohnort des Partners", "Bundesland", "Regional-Cluster", "Partner von"]);

function Meta({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-start gap-2">
      <span className="mt-0.5 shrink-0 text-ink-3">{icon}</span>
      <div className="min-w-0">
        <p className="text-[11px] text-ink-3">{label}</p>
        <p className="truncate text-sm font-medium text-ink">{children}</p>
      </div>
    </div>
  );
}

function Header({ project: p }: { project: ProjectDetail }) {
  const { t } = useI18n();
  const tx = useAsanaText();
  const none = <span className="font-normal text-ink-3">—</span>;
  const fields = Object.entries(p.fields).filter(([k]) => !SHOWN_FIELDS.has(k));
  const total = p.open_tasks + p.done_tasks;
  return (
    <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="card mt-4 min-w-0 p-4 sm:p-5">
      <div className="flex min-w-0 flex-wrap items-start gap-x-4 gap-y-3">
        <Avatar agent={{ name: p.partner_name, avatar_color: "" }} size={48} />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h1 className="min-w-0 truncate text-2xl font-medium tracking-tight sm:text-[2rem]">{p.partner_name}</h1>
            <PhasePill phase={p.phase} color={p.phase_color} className="text-[11px]" />
          </div>
          <p className="mt-1 truncate text-sm text-ink-3" title={p.name}>
            {p.name}
            {total > 0 && <> · {t("proj.tasksDone", { done: number(p.done_tasks), total: number(total) })}</>}
            {p.last_activity_at && <> · {t("proj.lastActivity", { time: relativeTime(p.last_activity_at) })}</>}
          </p>
        </div>
        {p.permalink_url && (
          <a href={p.permalink_url} target="_blank" rel="noreferrer noopener" className="btn btn-ghost h-9 shrink-0 px-3 text-xs max-sm:w-full max-sm:justify-center">
            <ExternalLink size={14} /> {t("proj.openInAsana")}
          </a>
        )}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 rounded-2xl border border-line p-3.5 sm:grid-cols-3 lg:grid-cols-6">
        <Meta icon={<UserRound size={14} />} label={t("proj.manager")}>{p.owner_name ?? none}</Meta>
        <Meta icon={<MapPin size={14} />} label={t("proj.city")}>{p.city ?? none}</Meta>
        <Meta icon={<MapPin size={14} />} label={t("proj.state")}>{p.federal_state ? tx(p.federal_state) : none}</Meta>
        <Meta icon={<MapPin size={14} />} label={t("proj.cluster")}>{p.cluster ? tx(p.cluster) : none}</Meta>
        <Meta icon={<CalendarDays size={14} />} label={t("proj.startedOn")}>{p.started_on ? longDate(p.started_on) : none}</Meta>
        <Meta icon={<CalendarDays size={14} />} label={t("proj.openingOn")}>{p.opening_on ? longDate(p.opening_on) : none}</Meta>
      </div>

      {fields.length > 0 && (
        <dl className="mt-3 flex min-w-0 flex-wrap gap-1.5" aria-label={t("proj.fields")}>
          {fields.map(([k, v]) => (
            <div key={k} className="inline-flex max-w-full min-w-0 items-center gap-1 rounded-full border border-line bg-surface-solid px-2.5 py-1 text-xs">
              <dt className="shrink-0 text-ink-3">{tx(k)}:</dt>
              <dd className="truncate text-ink-2" title={tx(v)}>{tx(v)}</dd>
            </div>
          ))}
        </dl>
      )}
    </motion.section>
  );
}

function KpiTiles({ project: p }: { project: ProjectDetail }) {
  const { t } = useI18n();
  const k = p.kpis;
  const n = (v: number) => <AnimatedNumber value={v} format={number} />;
  return (
    <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      <Kpi i={0} label={t("proj.kpi.open")} value={n(k.open_tasks)} />
      <Kpi i={1} label={t("proj.kpi.overdue")} value={<span className={cn(k.overdue > 0 && "text-bad")}>{n(k.overdue)}</span>} />
      <Kpi i={2} label={t("proj.kpi.waiting")} hint={t("proj.kpi.waitingHint")} value={n(k.waiting_on_partner)} />
      <Kpi i={3} label={t("proj.kpi.properties")} value={n(k.properties)} />
      <Kpi i={4} accent={k.signed > 0} label={t("proj.kpi.signed")} value={n(k.signed)} />
      <Kpi i={5} label={t("proj.kpi.comments")} value={n(k.comments)} />
    </div>
  );
}

/** Rent of this partner: the signed lease (their studio) or, while searching, what the candidates cost. */
function RentStrip({ project: p }: { project: ProjectDetail }) {
  const { t } = useI18n();
  const dash = "—";
  const perSqm = p.rent_price_per_sqm != null ? `${moneyCents(p.rent_price_per_sqm)}/m²` : dash;
  const signed = p.rent_month != null;
  const items: [string, string, string?][] = signed
    ? [
        [t("proj.rent.monthly"), money(p.rent_month!), t("proj.rent.yearly", { v: money(p.rent_year ?? p.rent_month! * 12) })],
        [t("proj.rent.perSqm"), perSqm],
        [t("proj.rent.rentFree"), p.rent_free_months != null ? number(p.rent_free_months) : dash],
        [t("proj.rent.conversion"), p.conversion_costs != null ? money(p.conversion_costs) : dash],
      ]
    : [
        [t("proj.rent.candidateRange"),
          p.candidate_rent_min != null && p.candidate_rent_max != null
            ? p.candidate_rent_min === p.candidate_rent_max ? money(p.candidate_rent_min) : `${money(p.candidate_rent_min)} – ${money(p.candidate_rent_max)}`
            : dash,
          t("proj.rent.perMonthHint")],
        [t("proj.rent.candidatePerSqm"), perSqm],
      ];
  return (
    <section className="card mt-3 min-w-0 p-4">
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-medium">{t("proj.rent.title")}</h2>
        <p className="text-xs text-ink-3">{t(signed ? "proj.rent.signedSub" : "proj.rent.searchingSub")}</p>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {items.map(([label, value, hint], i) => (
          <div key={label} className={cn("min-w-0 rounded-2xl p-3", i === 0 && signed ? "bg-brand-soft" : "border border-line")}>
            <dt className="text-xs text-ink-3">{label}</dt>
            <dd className="tabular mt-1 truncate text-lg font-semibold tracking-tight">{value}</dd>
            {hint && <dd className="text-[11px] text-ink-3">{hint}</dd>}
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * Section tabs of the project: underlined tabs in their own bar, so they read as navigation and are never mistaken
 * for the lime pill filters inside each tab. Sticks to the top while a long tab scrolls; counts come from the KPIs.
 */
function ProjectTabs({ project: p, tab, onTab }: { project: ProjectDetail; tab: Tab; onTab: (t: Tab) => void }) {
  const { t } = useI18n();
  const counts: Partial<Record<Tab, number>> = { properties: p.kpis.properties, deals: p.kpis.open_tasks, comms: p.kpis.comments };
  return (
    <nav aria-label={t("proj.tabs")} className="card sticky top-3 z-20 mt-6 rounded-2xl">
      <div role="tablist" className="no-scrollbar flex min-w-0 items-center gap-1 overflow-x-auto px-2">
        {TABS.map((v) => {
          const Icon = TAB_ICON[v];
          const active = tab === v;
          const n = counts[v];
          return (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onTab(v)}
              className={cn(
                "relative flex shrink-0 items-center gap-2 px-3 py-3 text-sm whitespace-nowrap transition-colors",
                active ? "font-medium text-ink" : "text-ink-2 hover:text-ink",
              )}
            >
              <Icon size={15} className={active ? "text-ink" : "text-ink-3"} />
              {t(TAB_LABEL[v])}
              {n != null && (
                <span className={cn("tabular grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-semibold",
                  active ? "bg-brand text-brand-ink" : "bg-surface-muted text-ink-3")}>
                  {number(n)}
                </span>
              )}
              {active && <motion.span layoutId="project-tab-underline" className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-brand" />}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

/** Project detail (/listings/:projectGid): one partner project with Properties | Deals | Communications | Location. */
export default function ProjectDetailPage() {
  const { t } = useI18n();
  const { projectGid = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const rawTab = params.get("tab") as Tab | null;
  const tab: Tab = rawTab && TABS.includes(rawTab) ? rawTab : "properties";
  const res = usePartnerProject(projectGid);
  const p = res.data;
  const notFound = res.error instanceof ApiError && res.error.status === 404;

  /** A tab owns its URL params: switching keeps only `tab`. */
  const switchTab = useCallback(
    (next: Tab) => setParams(next === "properties" ? {} : { tab: next }),
    [setParams],
  );

  const crumbs = [
    { label: t("crumb.workspace"), to: "/" },
    { label: t("nav.listings"), to: "/listings" },
    { label: p?.partner_name ?? (notFound ? t("proj.notFoundTitle") : "…") },
  ];

  return (
    <>
      <SubBar crumbs={crumbs} />

      <Link to="/listings" className="mt-4 inline-flex items-center gap-1.5 text-xs text-ink-3 hover:text-ink">
        <ArrowLeft size={13} /> {t("proj.back")}
      </Link>

      {notFound ? (
        <div className="card mt-4">
          <EmptyState
            title={t("proj.notFoundTitle")}
            body={t("proj.notFoundBody")}
            action={<Link to="/listings" className="btn btn-ghost mt-2">{t("proj.back")}</Link>}
          />
        </div>
      ) : res.error ? (
        <div className="card mt-4"><ErrorState error={res.error} onRetry={() => void res.refetch()} /></div>
      ) : !p ? (
        <>
          <Skeleton className="mt-4 h-[196px] rounded-2xl" />
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-[72px] rounded-2xl" />)}
          </div>
        </>
      ) : (
        <>
          <Header project={p} />
          <KpiTiles project={p} />
          <RentStrip project={p} />

          <ProjectTabs project={p} tab={tab} onTab={switchTab} />

          {/* same gap under the tab bar for every tab (their own toolbars start flush) */}
          <div className="mt-4 min-w-0">
            {tab === "properties" && <PropertyList projectGid={p.gid} embedded />}
            {tab === "deals" && <PartnerBoard projectGid={p.gid} embedded />}
            {tab === "comms" && <CommsInbox projectGid={p.gid} embedded />}
            {tab === "location" && <ProjectLocation projectGid={p.gid} />}
          </div>
        </>
      )}
    </>
  );
}
