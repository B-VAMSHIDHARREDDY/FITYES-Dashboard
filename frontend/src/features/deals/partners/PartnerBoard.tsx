import { AnimatePresence, motion } from "framer-motion";
import { CalendarDays, CheckCircle2, ChevronDown, ExternalLink, FolderKanban, Layers, ListTree, Loader2, Paperclip, RefreshCw, Search, Users, X } from "lucide-react";
import { useCallback, useDeferredValue, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { useAsanaSync, usePartnerBoard, usePartnerProjects } from "@/api/hooks";
import type { BoardGroup, PartnerBoardQuery, PartnerTaskCard, TaskStatusFilter } from "@/api/types";
import { useProjectSectionLinks } from "@/components/layout/projectSections";
import { SubBar } from "@/components/layout/SubBar";
import { Avatar, EmptyState, ErrorState, Pill, Segmented, Select, type SelectOption, Skeleton } from "@/components/ui";
import { errorText } from "@/i18n/domain";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/cn";
import { number, relativeTime, shortDate } from "@/lib/format";

import { AsanaDot, AsanaPill, isOverdue, useAsanaText } from "./asana";
import { TaskDialog } from "./TaskDialog";

const NO_VALUE = "__none__";
const FIELD_PREFIX = "field:";
/** cards per column at first, and per "Show more" click (the API's default `limit`) */
const PAGE = 50;
/** the API's maximum `limit` */
const MAX_CARDS = 500;

/* ---------- sync status + button ---------- */
function SyncControl() {
  const { t } = useI18n();
  const { status, start } = useAsanaSync();
  const s = status.data;
  if (!s) return null;
  if (s.sample) return <Pill className="shrink-0">{t("pb.syncSample")}</Pill>;
  if (!s.configured) {
    return <span title={t("pb.syncOffHint")}><Pill className="shrink-0">{t("pb.syncOff")}</Pill></span>;
  }
  const running = s.running || start.isPending;
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span className="hidden min-w-0 truncate text-xs text-ink-3 md:inline" title={s.last_error ? t("pb.syncFailed", { error: s.last_error }) : undefined}>
        {running ? t("pb.syncing") : s.last_synced_at ? t("pb.synced", { time: relativeTime(s.last_synced_at) }) : t("pb.neverSynced")}
        {!running && s.last_error && <span className="ml-1 font-medium text-bad">!</span>}
      </span>
      <button className="btn btn-ghost h-8 shrink-0 px-2.5 text-xs" disabled={running} onClick={() => start.mutate()} title={start.isError ? errorText(t, start.error) : t("pb.sync")}>
        <RefreshCw size={13} className={cn(running && "animate-spin")} />
        <span className="hidden sm:inline">{t("pb.sync")}</span>
      </button>
    </div>
  );
}

/* ---------- task card ---------- */
function TaskCard({ task, i, showPartner, hideBadge, onOpen }: {
  task: PartnerTaskCard;
  i: number;
  showPartner: boolean;
  /** the grouping field: its value is already the column title */
  hideBadge: string | null;
  onOpen: (task: PartnerTaskCard) => void;
}) {
  const { t } = useI18n();
  const tx = useAsanaText();
  const overdue = isOverdue(task.due_on, task.completed);
  const badges = task.badges.filter((b) => b.name !== hideBadge);
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 8) * 0.025, duration: 0.25 }} className="min-w-0">
      <button
        type="button"
        onClick={() => onOpen(task)}
        className="group block w-full min-w-0 rounded-2xl border border-line bg-surface-solid p-3 text-left shadow-[var(--shadow)] transition-[border-color,box-shadow] hover:border-ink-3 hover:shadow-md focus-visible:border-ink focus-visible:outline-none"
      >
        <div className="flex min-w-0 items-start gap-1.5">
          <CheckCircle2 size={15} className={cn("mt-px shrink-0", task.completed ? "text-good" : "text-ink-3/60")} aria-hidden />
          <p className={cn("line-clamp-3 min-w-0 flex-1 text-[13px] leading-snug font-medium text-ink", task.completed && "text-ink-3 line-through decoration-1")}>
            {tx(task.name)}
          </p>
        </div>
        {badges.length > 0 && (
          <div className="mt-2 flex min-w-0 flex-wrap gap-1">
            {badges.map((b) => <AsanaPill key={b.name + b.value} color={b.color} title={tx(b.name)}>{tx(b.value)}</AsanaPill>)}
          </div>
        )}
        <div className="mt-2.5 flex min-w-0 items-center gap-2 border-t border-line pt-2 text-[11px] text-ink-3">
          {task.assignee_name && <Avatar agent={{ name: task.assignee_name, avatar_color: "" }} size={20} />}
          {showPartner ? (
            <span className="inline-flex min-w-0 flex-1 items-center gap-1" title={`${t("task.partner")}: ${task.partner_name}`}>
              <FolderKanban size={11} className="shrink-0" />
              <span className="truncate">{task.partner_name}</span>
            </span>
          ) : (
            <span className="min-w-0 flex-1 truncate">{task.assignee_name}</span>
          )}
          {task.due_on && (
            <span className={cn("inline-flex shrink-0 items-center gap-1", overdue && "font-semibold text-bad")} title={overdue ? t("pb.overdue") : undefined}>
              <CalendarDays size={11} /> {shortDate(task.due_on)}
            </span>
          )}
          {task.num_subtasks > 0 && (
            <span className="inline-flex shrink-0 items-center gap-0.5" title={t("pb.subtasks", { n: task.num_subtasks })}>
              <ListTree size={11} /> {task.num_subtasks}
            </span>
          )}
          {task.attachments > 0 && (
            <span className="inline-flex shrink-0 items-center gap-0.5" title={t("pb.files", { n: task.attachments })}>
              <Paperclip size={11} /> {task.attachments}
            </span>
          )}
        </div>
      </button>
    </motion.div>
  );
}

/* ---------- column ---------- */
function Column({ group, ci, limit, showPartner, hideBadge, dimmed, embedded, onOpen, onMore }: {
  group: BoardGroup;
  ci: number;
  /** cards this column shows; the board may have fetched more for another column */
  limit: number;
  showPartner: boolean;
  hideBadge: string | null;
  dimmed: boolean;
  embedded: boolean;
  onOpen: (task: PartnerTaskCard) => void;
  onMore: () => void;
}) {
  const { t } = useI18n();
  const tx = useAsanaText();
  const tasks = group.tasks.slice(0, limit);
  const more = group.total - tasks.length;
  // the column asked for more cards than have arrived yet
  const loading = group.tasks.length < Math.min(limit, group.total);
  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(ci, 10) * 0.03 }}
      className="card flex min-w-0 snap-start flex-col self-start p-2"
    >
      <header className="flex min-w-0 items-center gap-2 px-1.5 pt-1 pb-2">
        <AsanaDot color={group.color} className="size-2.5" />
        <p className="min-w-0 flex-1 truncate text-sm font-medium" title={group.label ? tx(group.label) : t("pb.noValue")}>
          {group.label ? tx(group.label) : <span className="text-ink-3">{t("pb.noValue")}</span>}
        </p>
        <Pill className="shrink-0">{number(group.total)}</Pill>
      </header>
      <div
        className={cn(
          "scrollbar-thin grid min-h-16 min-w-0 grid-cols-1 gap-2 p-0.5 sm:overflow-y-auto",
          // Embedded under the project header: a column never exceeds one screen, so once the page is
          // scrolled to the board only the column scrolls (no page + column double scroll).
          embedded ? "sm:max-h-[max(20rem,calc(100dvh-8rem))]" : "sm:max-h-[calc(100dvh-330px)]",
          dimmed && "opacity-60 transition-opacity",
        )}
      >
        {tasks.map((task, i) => (
          <TaskCard key={task.project_gid + task.gid} task={task} i={i} showPartner={showPartner} hideBadge={hideBadge} onOpen={onOpen} />
        ))}
        {group.total === 0 && <p className="rounded-xl border border-dashed border-line py-6 text-center text-xs text-ink-3">{t("pb.empty")}</p>}
        {more > 0 &&
          (limit < MAX_CARDS || loading ? (
            <button type="button" className="btn btn-ghost h-8 w-full justify-center text-xs" disabled={loading} onClick={onMore}>
              {loading ? <Loader2 size={13} className="animate-spin" /> : <ChevronDown size={13} />}
              {loading ? t("deals2.loadingMore") : t("deals2.showMore", { n: number(more) })}
            </button>
          ) : (
            <p className="px-1.5 py-2 text-center text-[11px] text-ink-3">
              {embedded ? t("deals2.capped", { n: number(more) }) : t("pb.more", { n: number(more) })}
            </p>
          ))}
      </div>
    </motion.section>
  );
}

/* ---------- search ---------- */
function SearchInput({ value, onChange, placeholder, className }: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <label className={cn("relative", className)}>
      <Search size={14} className="absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-3" />
      <input className="field h-8 w-full pr-7 pl-8" placeholder={placeholder} aria-label={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
      {value && (
        <button type="button" onClick={() => onChange("")} aria-label={t("common.close")} className="absolute top-1/2 right-2 -translate-y-1/2 text-ink-3 hover:text-ink">
          <X size={13} />
        </button>
      )}
    </label>
  );
}

/* ---------- page ---------- */
/**
 * The partner-projects board.
 * - `projectGid` fixes it to one project: the `partner` URL param, the partner picker and the partner
 *   info strip are ignored/hidden (the project detail page shows the partner).
 * - `embedded` drops the page chrome (SubBar, title, sync control) and puts the task search into the
 *   filter row, for use inside the project detail page.
 * Area, grouping, status and the open task stay in the URL either way.
 */
export function PartnerBoard({ projectGid, embedded = false }: { projectGid?: string; embedded?: boolean } = {}) {
  const { t } = useI18n();
  const sections = useProjectSectionLinks();
  const tx = useAsanaText();
  const [params, setParams] = useSearchParams();
  const fixed = !!projectGid;
  const project = projectGid ?? params.get("partner") ?? "";
  const area = params.get("area") ?? "";
  const groupBy = params.get("group") ?? "";
  const status = (["open", "done", "all"].includes(params.get("status") ?? "") ? params.get("status") : "open") as TaskStatusFilter;
  const [taskProject, taskGid] = (params.get("task") ?? "").split(":");
  const [q, setQ] = useState("");
  const query = useDeferredValue(q.trim());

  /** Filters live in the URL, so a filtered board or an open task can be bookmarked and shared. */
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

  /**
   * Per-column paging: each column shows PAGE cards and grows by PAGE per "Show more". The board is
   * fetched with the largest column limit (the API's `limit` is per column) and every other column is
   * cut back to its own limit. Limits belong to one filter combination and start over when it changes.
   */
  const filterKey = JSON.stringify([project, area, groupBy, query, status]);
  const [paging, setPaging] = useState<{ key: string; limits: Record<string, number> }>({ key: filterKey, limits: {} });
  const limits = paging.key === filterKey ? paging.limits : {};
  const fetchLimit = Math.max(PAGE, ...Object.values(limits));
  const showMore = (groupKey: string) =>
    setPaging({ key: filterKey, limits: { ...limits, [groupKey]: Math.min((limits[groupKey] ?? PAGE) + PAGE, MAX_CARDS) } });

  const projects = usePartnerProjects();
  // `limit` is a query param of GET /partner-board; it is only sent once a column asks for more.
  const boardQuery: PartnerBoardQuery & { limit?: number } = {
    project: project || undefined,
    area: area || undefined,
    group_by: groupBy || undefined,
    q: query || undefined,
    status,
    ...(fetchLimit > PAGE && { limit: fetchLimit }),
  };
  const board = usePartnerBoard(boardQuery);
  const data = board.data;
  const selected = fixed ? undefined : projects.data?.find((p) => p.gid === project);

  /** Dim the columns only while a filter change loads, not while one column loads more cards. */
  const [settledKey, setSettledKey] = useState(filterKey);
  if (data && !board.isPlaceholderData && settledKey !== filterKey) setSettledKey(filterKey);
  const dimmed = board.isPlaceholderData && settledKey !== filterKey;

  const partnerOptions = useMemo<SelectOption<string>[]>(() => {
    const list = projects.data ?? [];
    return [
      { value: "", label: t("pb.allPartners"), hint: number(list.reduce((s, p) => s + p.open_tasks, 0)), icon: <Users size={14} /> },
      ...list.map((p) => ({ value: p.gid, label: p.partner_name, text: `${p.partner_name} ${p.name}`, hint: number(p.open_tasks) })),
    ];
  }, [projects.data, t]);

  const groupOptions = useMemo<SelectOption<string>[]>(
    () =>
      (data?.group_options ?? []).map((o) => ({
        value: o.key,
        label: o.key === "partner" ? t("pb.group.partner") : o.key === "section" ? t("pb.group.section") : tx(o.label ?? o.key),
      })),
    [data?.group_options, t, tx],
  );

  const areaTotal = data?.areas.reduce((s, a) => s + a.count, 0) ?? 0;
  const areaOptions = [
    { value: "", label: <span className="tabular">{t("pb.allAreas")} · {number(areaTotal)}</span> },
    ...(data?.areas ?? []).map((a) => ({
      value: a.value,
      label: (
        <span className="inline-flex items-center gap-1.5">
          <AsanaDot color={a.color} />
          {a.value === NO_VALUE ? t("pb.noValue") : tx(a.value)}
          <span className="tabular opacity-60">{number(a.count)}</span>
        </span>
      ),
    })),
  ];
  // A tab that no longer has tasks (e.g. after switching partner) still needs to be selectable/visible.
  if (area && !areaOptions.some((o) => o.value === area)) {
    areaOptions.push({ value: area, label: <span>{area === NO_VALUE ? t("pb.noValue") : tx(area)} · 0</span> });
  }

  const groupField = data?.group_by.startsWith(FIELD_PREFIX) ? data.group_by.slice(FIELD_PREFIX.length) : null;
  const noProjects = !fixed && projects.data?.length === 0;

  return (
    <>
      {!embedded && (
        <>
          <SubBar
            crumbs={[{ label: t("crumb.workspace"), to: "/" }, { label: t("nav.deals") }]}
            links={sections}
            right={<SearchInput value={q} onChange={setQ} placeholder={t("pb.search")} className="flex-1 sm:w-56 sm:flex-none" />}
          />

          <div className="mt-6 flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-2xl font-medium tracking-tight sm:text-[2rem]">{t("pb.title")}</h1>
              <p className="mt-1 text-sm text-ink-3">{t("pb.subtitle")}</p>
            </div>
            <SyncControl />
          </div>
        </>
      )}

      {/* filters */}
      <div className={cn("flex flex-wrap items-center gap-2", !embedded && "mt-4")}>
        {embedded && (
          <SearchInput value={q} onChange={setQ} placeholder={fixed ? t("deals2.search") : t("pb.search")} className="w-full sm:w-64" />
        )}
        {!fixed && (
          <Select
            value={project}
            onChange={(v) => patch({ partner: v || null, area: null, group: null })}
            options={partnerOptions}
            ariaLabel={t("pb.partner")}
            searchable
            active={!!project}
            icon={<Users size={14} />}
            className="w-full sm:w-64"
          />
        )}
        {groupOptions.length > 0 && (
          <Select
            value={data?.group_by ?? ""}
            onChange={(v) => patch({ group: v })}
            options={groupOptions}
            ariaLabel={t("pb.groupBy")}
            active={!!groupBy}
            icon={<Layers size={14} />}
            className="min-w-0 flex-1 sm:w-56 sm:flex-none"
          />
        )}
        <Segmented
          layoutId="pb-status"
          size="sm"
          value={status}
          onChange={(v) => patch({ status: v === "open" ? null : v })}
          options={[
            { value: "open", label: t("pb.status.open") },
            { value: "done", label: t("pb.status.done") },
            { value: "all", label: t("pb.status.all") },
          ]}
        />
      </div>

      {selected && (
        <div className="card mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
          <div className="min-w-0">
            <p className="truncate font-medium">{selected.partner_name}</p>
            <p className="truncate text-xs text-ink-3">
              {selected.name}
              {selected.owner_name && ` · ${selected.owner_name}`} · {t("pb.openTasks", { n: selected.open_tasks })} / {t("pb.tasks", { n: selected.total_tasks })}
            </p>
          </div>
          <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
            {Object.entries(selected.fields).slice(0, 8).map(([k, v]) => (
              <span key={k} className="inline-flex max-w-full min-w-0 items-center gap-1 rounded-full border border-line px-2 py-0.5 text-[11px]">
                <span className="text-ink-3">{tx(k)}</span>
                <span className="truncate font-medium">{tx(v)}</span>
              </span>
            ))}
          </div>
          {selected.permalink_url && (
            <a href={selected.permalink_url} target="_blank" rel="noreferrer noopener" className="btn btn-ghost h-8 shrink-0 px-2.5 text-xs">
              <ExternalLink size={13} /> {t("task.openProject")}
            </a>
          )}
        </div>
      )}

      {/* area tabs: Bereich / Art values, like the tabs of an Asana partner project */}
      {data && data.areas.length > 0 && (
        <div className="mt-3" aria-label={t("pb.areas")}>
          <Segmented layoutId="pb-area" value={area} onChange={(v) => patch({ area: v || null, group: null })} options={areaOptions} />
        </div>
      )}

      {board.error ? (
        <div className="card mt-4"><ErrorState error={board.error} onRetry={() => void board.refetch()} /></div>
      ) : noProjects ? (
        <div className="card mt-4"><EmptyState title={t("pb.emptyTitle")} body={t("pb.emptyBody")} action={<div className="mt-2"><SyncControl /></div>} /></div>
      ) : !data ? (
        <div className="mt-4 grid grid-flow-col auto-cols-[85%] gap-3 overflow-hidden min-[480px]:auto-cols-[280px]">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="card grid gap-2 p-2"><Skeleton className="h-6" /><Skeleton className="h-24" /><Skeleton className="h-24" /></div>
          ))}
        </div>
      ) : data.total === 0 && data.groups.every((g) => g.total === 0) ? (
        <div className="card mt-4"><EmptyState title={query ? t("pb.noMatch") : t("pb.empty")} body={query ? `„${query}“` : undefined} /></div>
      ) : (
        <div className="scrollbar-thin mt-4 grid snap-x snap-mandatory grid-flow-col auto-cols-[85%] gap-3 overflow-x-auto pb-3 min-[480px]:auto-cols-[280px] sm:snap-none">
          {data.groups.map((g, ci) => (
            <Column
              key={g.key}
              group={g}
              ci={ci}
              limit={limits[g.key] ?? PAGE}
              showPartner={!project}
              hideBadge={groupField}
              dimmed={dimmed}
              embedded={embedded}
              onOpen={(task) => patch({ task: `${task.project_gid}:${task.gid}` })}
              onMore={() => showMore(g.key)}
            />
          ))}
        </div>
      )}

      <AnimatePresence>
        {taskProject && taskGid && (
          <TaskDialog key={`${taskProject}:${taskGid}`} projectGid={taskProject} gid={taskGid} onClose={() => patch({ task: null })} />
        )}
      </AnimatePresence>
    </>
  );
}
