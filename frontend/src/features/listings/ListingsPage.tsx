import { ArrowUpDown, Building2, FolderKanban, Search, X } from "lucide-react";
import { type ReactNode, useCallback, useDeferredValue, useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { useProjectSectionLinks } from "@/components/layout/projectSections";
import { SubBar } from "@/components/layout/SubBar";
import { EmptyState, ErrorState, Pagination, PAGE_SIZES, Segmented, Select, type SelectOption, Skeleton } from "@/components/ui";
import { AsanaDot, useAsanaText } from "@/features/deals/partners/asana";
import { NO_PHASE, PROJECT_SORTS, type ProjectPhaseCount, type ProjectSort, usePartnerProjects } from "@/features/projects/api";
import { ProjectCard } from "@/features/projects/ProjectCard";
import type { MessageKey } from "@/i18n/en";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/cn";
import { number } from "@/lib/format";

import { PropertyList } from "./PropertyList";

type View = "projects" | "properties";

const SORT_LABEL: Record<ProjectSort, MessageKey> = {
  recent: "proj.sort.recent",
  name: "proj.sort.name",
  start: "proj.sort.start",
  overdue: "proj.sort.overdue",
};

type Patch = (next: Record<string, string | null>) => void;

/* ---------- phase chips (journey order, Asana colours) ---------- */
function PhaseChips({ phases, value, onChange }: { phases: ProjectPhaseCount[]; value: string; onChange: (v: string) => void }) {
  const { t } = useI18n();
  const tx = useAsanaText();
  const total = phases.reduce((s, x) => s + x.count, 0);
  const chip = (key: string, active: boolean, label: ReactNode, count: number, color: string | null, dot: boolean) => (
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
    <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label={t("proj.phase")}>
      {chip("", value === "", t("proj.allPhases"), total, null, false)}
      {phases.map((p) => chip(p.value, value === p.value, p.value === NO_PHASE ? t("proj.noPhase") : tx(p.value), p.count, p.color, true))}
    </div>
  );
}

/* ---------- projects view: every partner project as a card, paged on the server ---------- */
function ProjectsView({ params, patch }: { params: URLSearchParams; patch: Patch }) {
  const { t } = useI18n();
  const q = params.get("q") ?? "";
  const query = useDeferredValue(q.trim());
  const phase = params.get("phase") ?? "";
  const rawSort = params.get("sort") as ProjectSort | null;
  const sort: ProjectSort = rawSort && PROJECT_SORTS.includes(rawSort) ? rawSort : "recent";
  const rawSize = Number(params.get("size"));
  const size = (PAGE_SIZES as readonly number[]).includes(rawSize) ? rawSize : PAGE_SIZES[0];
  const page = Math.max(1, Math.floor(Number(params.get("page")) || 1));

  const res = usePartnerProjects({ q: query || undefined, phase: phase || undefined, sort, page, page_size: size });
  const data = res.data;

  // a shared link (or a narrower filter) can point past the last page: go to the last one
  useEffect(() => {
    if (data && !res.isPlaceholderData && data.items.length === 0 && data.total > 0 && page > 1) {
      const last = Math.ceil(data.total / size);
      patch({ page: last > 1 ? String(last) : null });
    }
  }, [data, res.isPlaceholderData, page, size, patch]);

  const sortOptions: SelectOption<ProjectSort>[] = PROJECT_SORTS.map((s) => ({ value: s, label: t(SORT_LABEL[s]) }));
  const filtered = !!(query || phase);
  const nothingSynced = data && data.total === 0 && !filtered;

  return (
    <>
      {!nothingSynced && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <p className="text-xs text-ink-3">
            {data ? (data.total === 1 ? t("proj.countOne") : t("proj.count", { n: number(data.total) })) : " "}
          </p>
          <Select
            value={sort}
            onChange={(v) => patch({ sort: v === "recent" ? null : v, page: null })}
            options={sortOptions}
            ariaLabel={t("prop.sortBy")}
            active={sort !== "recent"}
            icon={<ArrowUpDown size={14} />}
            align="end"
            className="ml-auto w-full sm:w-56"
          />
        </div>
      )}

      {data && !nothingSynced && data.phases.length > 0 && (
        <PhaseChips phases={data.phases} value={phase} onChange={(v) => patch({ phase: v || null, page: null })} />
      )}

      {res.error ? (
        <div className="card mt-4"><ErrorState error={res.error} onRetry={() => void res.refetch()} /></div>
      ) : !data ? (
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-[178px] rounded-2xl" />)}
        </div>
      ) : nothingSynced ? (
        <div className="card mt-4">
          <EmptyState
            title={t("proj.emptyTitle")}
            body={t("proj.emptyBody")}
            action={<Link to="/deals" className="btn btn-ghost mt-2">{t("prop.openDeals")}</Link>}
          />
        </div>
      ) : data.total === 0 ? (
        <div className="card mt-4">
          <EmptyState
            title={t("proj.noMatch")}
            body={query ? `„${query}“` : undefined}
            action={
              <button type="button" className="btn btn-ghost mt-2" onClick={() => patch({ phase: null, q: null, page: null })}>
                {t("prop.resetFilters")}
              </button>
            }
          />
        </div>
      ) : (
        <>
          <div className={cn("mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3", res.isPlaceholderData && "opacity-60 transition-opacity")}>
            {data.items.map((p, i) => <ProjectCard key={p.gid} project={p} i={i} />)}
          </div>
          <Pagination
            className="card mt-3"
            page={page}
            size={size}
            total={data.total}
            onPage={(p) => {
              patch({ page: p > 1 ? String(p) : null });
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            onSize={(s) => patch({ size: s === PAGE_SIZES[0] ? null : String(s), page: null })}
          />
        </>
      )}
    </>
  );
}

/* ---------- page ---------- */
export default function ListingsPage() {
  const { t } = useI18n();
  const sections = useProjectSectionLinks();
  const [params, setParams] = useSearchParams();
  const view: View = params.get("view") === "properties" ? "properties" : "projects";
  // `q` is also what the global search in the top bar links to (/listings?q=…)
  const q = params.get("q") ?? "";

  /** Filters live in the URL, so a filtered list or an open property can be bookmarked and shared. */
  const patch = useCallback<Patch>(
    (next) =>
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

  /** Switching the view keeps only the search: each view has its own filters. */
  const switchView = (v: View) =>
    setParams(() => {
      const p = new URLSearchParams();
      if (v === "properties") p.set("view", v);
      if (q) p.set("q", q);
      return p;
    });

  const searchLabel = t(view === "projects" ? "prop.searchProjects" : "prop.search");

  return (
    <>
      <SubBar
        crumbs={[{ label: t("crumb.workspace"), to: "/" }, { label: t("nav.listings") }]}
        links={sections}
        right={
          <label className="relative flex-1 sm:flex-none">
            <Search size={14} className="absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-3" />
            <input
              className="field h-8 w-full pr-7 pl-8 sm:w-64"
              placeholder={searchLabel}
              aria-label={searchLabel}
              value={q}
              onChange={(e) => patch({ q: e.target.value, page: null })}
            />
            {q && (
              <button type="button" onClick={() => patch({ q: null, page: null })} aria-label={t("prop.clearSearch")} className="absolute top-1/2 right-2 -translate-y-1/2 text-ink-3 hover:text-ink">
                <X size={13} />
              </button>
            )}
          </label>
        }
      />

      <div className="mt-6 flex min-w-0 flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-medium tracking-tight sm:text-[2rem]">{t("prop.title")}</h1>
          <p className="mt-1 max-w-2xl text-sm text-ink-3">{t("prop.subtitle")}</p>
        </div>
        <Segmented
          layoutId="prop-view"
          value={view}
          onChange={switchView}
          options={[
            { value: "projects" as View, label: <span className="inline-flex items-center gap-1.5"><FolderKanban size={13} />{t("prop.view.projects")}</span> },
            { value: "properties" as View, label: <span className="inline-flex items-center gap-1.5"><Building2 size={13} />{t("prop.view.properties")}</span> },
          ]}
        />
      </div>

      {view === "projects" ? <ProjectsView params={params} patch={patch} /> : <PropertyList />}
    </>
  );
}
