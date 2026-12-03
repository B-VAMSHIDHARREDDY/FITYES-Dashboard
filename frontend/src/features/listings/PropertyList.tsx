import { AnimatePresence, motion } from "framer-motion";
import { ArrowDown, ArrowUpDown, CalendarDays, CheckCircle2, ExternalLink, FolderKanban, MapPin, MessageSquare, Paperclip, Search, X } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useCallback, useDeferredValue } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { AnimatedNumber, EmptyState, ErrorState, Pagination, Segmented, Select, type SelectOption, Skeleton, usePaged } from "@/components/ui";
import { AsanaDot, AsanaPill, useAsanaText } from "@/features/deals/partners/asana";
import { TaskDialog } from "@/features/deals/partners/TaskDialog";
import type { MessageKey } from "@/i18n/en";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/cn";
import { area, money, moneyCents, number, relativeTime, shortDate } from "@/lib/format";

import {
  NO_STATUS,
  type PartnerPropertyItem,
  type PartnerPropertyStatus,
  type PartnerPropertyTotals,
  PROPERTY_SORTS,
  type PropertySort,
  type PropertyState,
  usePartnerProperties,
} from "./partnerProperties";

const SORT_LABEL: Record<PropertySort, MessageKey> = {
  recent: "prop.sort.recent",
  status: "prop.sort.status",
  rent: "prop.sort.rent",
  area: "prop.sort.area",
  price_per_sqm: "prop.sort.price_per_sqm",
  potential: "prop.sort.potential",
};
const STATES: PropertyState[] = ["active", "lost", "all"];
const STATE_LABEL: Record<PropertyState, MessageKey> = { active: "prop.state.active", lost: "prop.state.lost", all: "prop.state.all" };

const perSqm = (n: number) => moneyCents(n);
const dash = <span className="text-ink-3">—</span>;
const projectLink = (gid: string) => `/listings/${encodeURIComponent(gid)}`;

/* ---------- KPI strip ---------- */
export function Kpi({ label, value, hint, i, accent }: { label: string; value: ReactNode; hint?: string; i: number; accent?: boolean }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: i * 0.04 }}
      className={cn("card min-w-0 px-4 py-3", accent && "bg-brand-soft")}
    >
      <p className="truncate text-xs text-ink-3">{label}</p>
      <p className="mt-1 text-2xl font-medium tracking-tight">{value}</p>
      {hint && <p className="mt-0.5 truncate text-[11px] text-ink-3" title={hint}>{hint}</p>}
    </motion.div>
  );
}

function KpiStrip({ totals }: { totals: PartnerPropertyTotals }) {
  const { t } = useI18n();
  return (
    <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      <Kpi i={0} label={t("prop.kpi.pipeline")} hint={t("prop.kpi.pipelineHint")} value={<AnimatedNumber value={totals.pipeline} format={number} />} />
      <Kpi i={1} label={t("prop.kpi.viewing")} hint={t("prop.kpi.viewingHint")} value={<AnimatedNumber value={totals.viewing} format={number} />} />
      <Kpi i={2} label={t("prop.kpi.negotiation")} hint={t("prop.kpi.negotiationHint")} value={<AnimatedNumber value={totals.negotiation} format={number} />} />
      <Kpi
        i={3}
        accent
        label={t("prop.kpi.signed")}
        hint={t("prop.kpi.signedHint", { rent: money(totals.signed_monthly_rent) })}
        value={<AnimatedNumber value={totals.signed} format={number} />}
      />
      <Kpi
        i={4}
        label={t("prop.kpi.avgPrice")}
        hint={t("prop.kpi.avgPriceHint")}
        value={totals.avg_price_per_sqm != null ? <AnimatedNumber value={totals.avg_price_per_sqm} format={perSqm} /> : dash}
      />
    </div>
  );
}

/* ---------- status chips (Asana order + colours) ---------- */
function StatusChips({ statuses, value, onChange, hideEmpty }: { statuses: PartnerPropertyStatus[]; value: string; onChange: (v: string) => void; hideEmpty: boolean }) {
  const { t } = useI18n();
  const tx = useAsanaText();
  const total = statuses.reduce((s, x) => s + x.count, 0);
  const shown = hideEmpty ? statuses.filter((s) => s.count > 0 || s.value === value) : statuses;
  const chip = (key: string, active: boolean, label: ReactNode, count: number, color: string | null | undefined, dot: boolean) => (
    <button
      key={key}
      type="button"
      aria-pressed={active}
      onClick={() => onChange(active ? "" : key)}
      className={cn(
        "inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs whitespace-nowrap transition-colors",
        active ? "border-transparent bg-brand text-brand-ink" : "border-line bg-surface-solid text-ink-2 hover:border-ink-3 hover:text-ink",
        !active && count === 0 && "opacity-50",
      )}
    >
      {dot && <AsanaDot color={color} />}
      <span className="truncate">{label}</span>
      <span className={cn("tabular", active ? "opacity-80" : "text-ink-3")}>{number(count)}</span>
    </button>
  );
  return (
    <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label={t("prop.statuses")}>
      {chip("", value === "", t("prop.allStatuses"), total, null, false)}
      {shown.map((s) => chip(s.value, value === s.value, s.value === NO_STATUS ? t("prop.noStatus") : tx(s.value), s.count, s.color, true))}
    </div>
  );
}

/* ---------- shared bits ---------- */
function StatusPill({ item }: { item: PartnerPropertyItem }) {
  const { t } = useI18n();
  const tx = useAsanaText();
  return item.status ? <AsanaPill color={item.status_color} title={tx(item.status)}>{tx(item.status)}</AsanaPill> : <AsanaPill color={null}>{t("prop.noStatus")}</AsanaPill>;
}

function AddressBlock({ item }: { item: PartnerPropertyItem }) {
  const { t } = useI18n();
  const place = [item.postal_code, item.city].filter(Boolean).join(" ");
  return (
    <div className="flex min-w-0 items-start gap-1.5">
      {item.completed ? (
        <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-good" aria-label={t("prop.completed")} />
      ) : (
        <MapPin size={14} className="mt-0.5 shrink-0 text-ink-3" aria-hidden />
      )}
      <div className="min-w-0">
        <p className="truncate font-medium text-ink" title={item.address}>{item.street ?? item.address}</p>
        {place && <p className="truncate text-xs text-ink-3">{place}</p>}
      </div>
      {item.listing_url && (
        <a
          href={item.listing_url}
          target="_blank"
          rel="noreferrer noopener"
          onClick={(e) => e.stopPropagation()}
          title={t("prop.listing")}
          aria-label={t("prop.listing")}
          className="mt-0.5 shrink-0 text-ink-3 hover:text-ink"
        >
          <ExternalLink size={13} />
        </a>
      )}
    </div>
  );
}

function Activity({ item }: { item: PartnerPropertyItem }) {
  const { t } = useI18n();
  return (
    <span className="inline-flex items-center gap-2.5 text-xs text-ink-3">
      <span className={cn("inline-flex items-center gap-0.5", item.comments > 0 && "text-ink-2")} title={t("prop.comments", { n: item.comments })}>
        <MessageSquare size={12} /> <span className="tabular">{item.comments}</span>
      </span>
      <span className={cn("inline-flex items-center gap-0.5", item.attachments > 0 && "text-ink-2")} title={t("prop.files", { n: item.attachments })}>
        <Paperclip size={12} /> <span className="tabular">{item.attachments}</span>
      </span>
    </span>
  );
}

/** Partner name linking to the project detail page (does not open the property popup). */
function PartnerLink({ item, className }: { item: PartnerPropertyItem; className?: string }) {
  const { t } = useI18n();
  return (
    <Link
      to={projectLink(item.project_gid)}
      onClick={(e) => e.stopPropagation()}
      title={t("prop.openProject", { name: item.partner_name })}
      className={cn("truncate hover:text-ink hover:underline", className)}
    >
      {item.partner_name}
    </Link>
  );
}

/* ---------- desktop table ---------- */
function SortHeader({ label, sortKey, sort, onSort, align = "left", title }: {
  label: string;
  sortKey?: PropertySort;
  sort: PropertySort;
  onSort: (s: PropertySort) => void;
  align?: "left" | "right";
  title?: string;
}) {
  const active = sortKey === sort;
  return (
    <th scope="col" className={cn("px-3 py-2.5 text-[11px] font-medium tracking-wide whitespace-nowrap text-ink-3 uppercase", align === "right" && "text-right")} title={title} aria-sort={active ? "descending" : undefined}>
      {sortKey ? (
        <button type="button" onClick={() => onSort(sortKey)} className={cn("inline-flex items-center gap-1 uppercase hover:text-ink", active && "text-ink")}>
          {label}
          {active ? <ArrowDown size={11} /> : <ArrowUpDown size={11} className="opacity-40" />}
        </button>
      ) : (
        label
      )}
    </th>
  );
}

function PropertyTable({ items, sort, onSort, onOpen, showPartner, dimmed }: {
  items: PartnerPropertyItem[];
  sort: PropertySort;
  onSort: (s: PropertySort) => void;
  onOpen: (item: PartnerPropertyItem) => void;
  showPartner: boolean;
  dimmed: boolean;
}) {
  const { t } = useI18n();
  const onKey = (e: KeyboardEvent, item: PartnerPropertyItem) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onOpen(item);
    }
  };
  return (
    <div className={cn("card scrollbar-thin mt-3 hidden overflow-x-auto p-0 lg:block", dimmed && "opacity-60 transition-opacity")}>
      <table className="w-full min-w-[960px] border-collapse text-sm">
        <thead className="border-b border-line">
          <tr>
            <SortHeader label={t("prop.col.address")} sort={sort} onSort={onSort} />
            {showPartner && <SortHeader label={t("prop.col.partner")} sort={sort} onSort={onSort} />}
            <SortHeader label={t("prop.col.status")} sortKey="status" sort={sort} onSort={onSort} />
            <SortHeader label={t("prop.col.area")} sortKey="area" sort={sort} onSort={onSort} align="right" />
            <SortHeader label={t("prop.col.rent")} sortKey="rent" sort={sort} onSort={onSort} align="right" title={t("prop.rentHint")} />
            <SortHeader label={t("prop.col.price")} sortKey="price_per_sqm" sort={sort} onSort={onSort} align="right" />
            <SortHeader label={t("prop.col.potential")} sortKey="potential" sort={sort} onSort={onSort} align="right" title={t("prop.potentialHint")} />
            <SortHeader label={t("prop.col.activity")} sort={sort} onSort={onSort} />
            <SortHeader label={t("prop.col.updated")} sortKey="recent" sort={sort} onSort={onSort} align="right" />
          </tr>
        </thead>
        <tbody>
          {items.map((item, i) => (
            <motion.tr
              key={item.project_gid + item.gid}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: Math.min(i, 12) * 0.015 }}
              tabIndex={0}
              role="button"
              onClick={() => onOpen(item)}
              onKeyDown={(e) => onKey(e, item)}
              className="cursor-pointer border-b border-line last:border-0 hover:bg-surface-muted focus-visible:bg-surface-muted focus-visible:outline-none"
            >
              <td className="max-w-72 px-3 py-2.5"><AddressBlock item={item} /></td>
              {showPartner && (
                <td className="max-w-48 px-3 py-2.5">
                  <p className="truncate text-ink-2"><PartnerLink item={item} /></p>
                  {item.partner_manager && <p className="truncate text-xs text-ink-3" title={t("prop.manager", { name: item.partner_manager })}>{item.partner_manager}</p>}
                </td>
              )}
              <td className="max-w-60 px-3 py-2.5">
                <StatusPill item={item} />
                {item.opening_on && <p className="mt-1 text-[11px] text-ink-3">{t("prop.opening", { date: shortDate(item.opening_on) })}</p>}
              </td>
              <td className="tabular px-3 py-2.5 text-right whitespace-nowrap">{item.area_sqm != null ? area(item.area_sqm) : dash}</td>
              <td className="tabular px-3 py-2.5 text-right font-medium whitespace-nowrap">{item.rent_month != null ? money(item.rent_month) : dash}</td>
              <td className="tabular px-3 py-2.5 text-right whitespace-nowrap" title={item.service_charges_per_sqm != null ? t("prop.serviceCharges", { value: perSqm(item.service_charges_per_sqm) }) : undefined}>
                {item.price_per_sqm != null ? perSqm(item.price_per_sqm) : dash}
              </td>
              <td className="tabular px-3 py-2.5 text-right whitespace-nowrap">{item.potential_10 != null ? number(item.potential_10) : dash}</td>
              <td className="px-3 py-2.5"><Activity item={item} /></td>
              <td className="px-3 py-2.5 text-right text-xs whitespace-nowrap text-ink-3">{item.modified_at ? relativeTime(item.modified_at) : "—"}</td>
            </motion.tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---------- phone / tablet cards ---------- */
function Figure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-[10.5px] text-ink-3">{label}</p>
      <p className="tabular truncate text-sm font-medium">{children}</p>
    </div>
  );
}

function PropertyCards({ items, onOpen, showPartner, dimmed }: {
  items: PartnerPropertyItem[];
  onOpen: (item: PartnerPropertyItem) => void;
  showPartner: boolean;
  dimmed: boolean;
}) {
  const { t } = useI18n();
  return (
    <div className={cn("mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:hidden", dimmed && "opacity-60 transition-opacity")}>
      {items.map((item, i) => (
        <motion.div key={item.project_gid + item.gid} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 8) * 0.025 }} className="min-w-0">
          <div
            role="button"
            tabIndex={0}
            onClick={() => onOpen(item)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onOpen(item);
              }
            }}
            className="card block w-full min-w-0 cursor-pointer p-3.5 text-left text-sm transition-[border-color] hover:border-ink-3 focus-visible:border-ink focus-visible:outline-none"
          >
            <AddressBlock item={item} />
            <div className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5">
              <StatusPill item={item} />
              {item.opening_on && (
                <span className="inline-flex items-center gap-1 text-[11px] text-ink-3">
                  <CalendarDays size={11} /> {t("prop.opening", { date: shortDate(item.opening_on) })}
                </span>
              )}
            </div>
            <div className="mt-3 grid grid-cols-4 gap-2 border-t border-line pt-2.5">
              <Figure label={t("prop.col.area")}>{item.area_sqm != null ? area(item.area_sqm) : "—"}</Figure>
              <Figure label={t("prop.col.rent")}>{item.rent_month != null ? money(item.rent_month) : "—"}</Figure>
              <Figure label={t("prop.col.price")}>{item.price_per_sqm != null ? perSqm(item.price_per_sqm) : "—"}</Figure>
              <Figure label={t("prop.col.potential")}>{item.potential_10 != null ? number(item.potential_10) : "—"}</Figure>
            </div>
            <div className="mt-2.5 flex min-w-0 items-center gap-2 text-xs text-ink-3">
              {showPartner ? (
                <span className="inline-flex min-w-0 flex-1 items-center gap-1" title={item.partner_manager ? t("prop.manager", { name: item.partner_manager }) : undefined}>
                  <FolderKanban size={12} className="shrink-0" />
                  <PartnerLink item={item} />
                </span>
              ) : (
                <span className="min-w-0 flex-1 truncate">{item.assignee_name}</span>
              )}
              <Activity item={item} />
              {item.modified_at && <span className="shrink-0">{relativeTime(item.modified_at)}</span>}
            </div>
          </div>
        </motion.div>
      ))}
    </div>
  );
}

/**
 * The property list: status chips, state / sort filters, table (desktop) or cards (phone), paged on the
 * client, and the property popup (`?task=<project>:<task>`). Renders no page chrome (SubBar, title).
 *
 * - `projectGid` limits it to one partner project (no partner column).
 * - `embedded` = inside the project detail page: brings its own search field and skips the KPI strip
 *   (the page shows the project's KPIs). Otherwise the search is the page's `?q=` field.
 *
 * Filters live in the URL (`q`, `status`, `show`, `sort`, `task`), so a view can be bookmarked and shared.
 */
export function PropertyList({ projectGid, embedded = false }: { projectGid?: string; embedded?: boolean } = {}) {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const status = params.get("status") ?? "";
  const rawSort = params.get("sort") as PropertySort | null;
  const sort: PropertySort = rawSort && PROPERTY_SORTS.includes(rawSort) ? rawSort : "recent";
  const rawState = params.get("show") as PropertyState | null;
  const state: PropertyState = rawState && STATES.includes(rawState) ? rawState : "active";
  const q = params.get("q") ?? "";
  const query = useDeferredValue(q.trim());
  const [taskProject, taskGid] = (params.get("task") ?? "").split(":");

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

  const res = usePartnerProperties({
    project: projectGid || undefined,
    status: status || undefined,
    q: query || undefined,
    state,
    sort,
  });
  const data = res.data;
  const { items: pageItems, pager } = usePaged(data?.items ?? [], { resetKey: `${projectGid}|${status}|${query}|${state}|${sort}` });

  const sortOptions: SelectOption<PropertySort>[] = PROPERTY_SORTS.map((s) => ({ value: s, label: t(SORT_LABEL[s]) }));
  const filtered = !!(status || query || state !== "active");
  const nothingSynced = data && data.partners.length === 0;
  const noneForProject = !!projectGid && data && !query && data.totals.properties === 0;
  const open = (item: PartnerPropertyItem) => patch({ task: `${item.project_gid}:${item.gid}` });

  return (
    <div className="min-w-0">
      {!embedded &&
        (data ? (
          !nothingSynced && <KpiStrip totals={data.totals} />
        ) : (
          !res.error && (
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-[88px] rounded-2xl" />)}
            </div>
          )
        ))}

      {/* filters */}
      {!nothingSynced && !noneForProject && (
        <div className={cn("flex flex-wrap items-center gap-2", !embedded && "mt-4")}>
          {embedded && (
            <label className="relative w-full sm:w-64">
              <Search size={14} className="absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-3" />
              <input
                className="field h-8 w-full pr-7 pl-8"
                placeholder={t("prop.searchProject")}
                aria-label={t("prop.searchProject")}
                value={q}
                onChange={(e) => patch({ q: e.target.value })}
              />
              {q && (
                <button type="button" onClick={() => patch({ q: null })} aria-label={t("prop.clearSearch")} className="absolute top-1/2 right-2 -translate-y-1/2 text-ink-3 hover:text-ink">
                  <X size={13} />
                </button>
              )}
            </label>
          )}
          <Segmented
            layoutId={embedded ? "prop-state-embedded" : "prop-state"}
            size="sm"
            value={status ? ("" as PropertyState) : state}
            onChange={(v) => patch({ show: v === "active" ? null : v, status: null })}
            options={STATES.map((s) => ({ value: s, label: t(STATE_LABEL[s]) }))}
          />
          <Select
            value={sort}
            onChange={(v) => patch({ sort: v === "recent" ? null : v })}
            options={sortOptions}
            ariaLabel={t("prop.sortBy")}
            active={sort !== "recent"}
            icon={<ArrowUpDown size={14} />}
            align="end"
            className="min-w-0 flex-1 sm:ml-auto sm:w-56 sm:flex-none"
          />
        </div>
      )}

      {data && !nothingSynced && !noneForProject && data.statuses.length > 0 && (
        <StatusChips statuses={data.statuses} value={status} onChange={(v) => patch({ status: v || null })} hideEmpty={!!projectGid} />
      )}

      {res.error ? (
        <div className="card mt-4"><ErrorState error={res.error} onRetry={() => void res.refetch()} /></div>
      ) : !data ? (
        <div className="card mt-4 grid gap-2 p-3">
          {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-12" />)}
        </div>
      ) : nothingSynced ? (
        <div className="card mt-4">
          <EmptyState
            title={t("prop.emptyTitle")}
            body={t("prop.emptyBody")}
            action={<Link to="/deals" className="btn btn-ghost mt-2">{t("prop.openDeals")}</Link>}
          />
        </div>
      ) : noneForProject ? (
        <div className="card mt-4">
          <EmptyState title={t("prop.projectEmptyTitle")} body={t("prop.projectEmptyBody")} />
        </div>
      ) : data.items.length === 0 ? (
        <div className="card mt-4">
          <EmptyState
            title={t("prop.noMatch")}
            body={query ? `„${query}“` : undefined}
            action={filtered ? (
              <button type="button" className="btn btn-ghost mt-2" onClick={() => patch({ status: null, q: null, show: null })}>
                {t("prop.resetFilters")}
              </button>
            ) : undefined}
          />
        </div>
      ) : (
        <>
          <p className="mt-4 text-xs text-ink-3">{data.total === 1 ? t("prop.countOne") : t("prop.count", { n: number(data.total) })}</p>
          <PropertyTable items={pageItems} sort={sort} onSort={(s) => patch({ sort: s === "recent" ? null : s })} onOpen={open} showPartner={!projectGid} dimmed={res.isPlaceholderData} />
          <PropertyCards items={pageItems} onOpen={open} showPartner={!projectGid} dimmed={res.isPlaceholderData} />
          <Pagination {...pager} className="card mt-3" />
        </>
      )}

      <AnimatePresence>
        {taskProject && taskGid && (
          <TaskDialog key={`${taskProject}:${taskGid}`} projectGid={taskProject} gid={taskGid} onClose={() => patch({ task: null })} />
        )}
      </AnimatePresence>
    </div>
  );
}
