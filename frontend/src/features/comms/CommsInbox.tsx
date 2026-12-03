import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, CheckCircle2, ExternalLink, Info, MessagesSquare, PanelTopOpen, Search, Users, X } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { EmptyState, ErrorState, Pagination, Segmented, Select, type SelectOption, Skeleton } from "@/components/ui";
import { AsanaPill, useAsanaText } from "@/features/deals/partners/asana";
import { TaskDialog } from "@/features/deals/partners/TaskDialog";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/cn";
import { number, relativeTime } from "@/lib/format";

import { type CommsThread, useTaskComments } from "./api";
import { AuthorAvatar, CommentTimeline } from "./CommentTimeline";
import { PAGE_SIZE, threadKey, usePatchParams, useInbox, WINDOWS } from "./inbox";

/* ---------- search ---------- */
/** Search box for the inbox; writes the (trimmed) text to `q` in the URL and goes back to page 1. */
export function CommsSearch({ className }: { className?: string }) {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const patch = usePatchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const query = useDeferredValue(q.trim());

  useEffect(() => {
    if ((params.get("q") ?? "") !== query) patch({ q: query || null, page: null });
  }, [query, params, patch]);

  return (
    <label className={cn("relative", className)}>
      <Search size={14} className="absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-3" />
      <input className="field h-8 w-full pr-7 pl-8" placeholder={t("comms.search")} aria-label={t("comms.search")} value={q} onChange={(e) => setQ(e.target.value)} />
      {q && (
        <button type="button" onClick={() => setQ("")} aria-label={t("common.close")} className="absolute top-1/2 right-2 -translate-y-1/2 text-ink-3 hover:text-ink">
          <X size={13} />
        </button>
      )}
    </label>
  );
}

/* ---------- thread list ---------- */
function ThreadRow({ thread, i, selected, showPartner, onSelect }: {
  thread: CommsThread;
  i: number;
  selected: boolean;
  showPartner: boolean;
  onSelect: () => void;
}) {
  const { t } = useI18n();
  const tx = useAsanaText();
  const last = thread.last_comment;
  return (
    <motion.li initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 12) * 0.015, duration: 0.2 }}>
      <button
        type="button"
        onClick={onSelect}
        aria-current={selected ? "true" : undefined}
        className={cn(
          "relative flex w-full min-w-0 gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors focus-visible:outline-none",
          selected ? "bg-surface-muted" : "hover:bg-surface-muted/60 focus-visible:bg-surface-muted/60",
        )}
      >
        {selected && <motion.span layoutId="comms-selected" className="absolute inset-y-2.5 left-0 w-0.5 rounded-full bg-brand" />}
        <AuthorAvatar name={last.author_name} role={last.role} size={32} />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-baseline gap-2">
            <p className="min-w-0 flex-1 truncate text-sm font-medium text-ink">
              {last.role === "partner" && (
                <span title={t("comms.partnerWroteLast")} className="mr-1.5 inline-block size-1.5 -translate-y-0.5 rounded-full bg-brand-strong" />
              )}
              {showPartner ? thread.partner_name : tx(thread.task_name)}
            </p>
            <time dateTime={last.created_at} className="shrink-0 text-[11px] text-ink-3">{relativeTime(last.created_at)}</time>
          </div>
          {showPartner && (
            <p className="mt-0.5 flex min-w-0 items-center gap-1 text-[12.5px] text-ink-2">
              {thread.completed && <CheckCircle2 size={12} className="shrink-0 text-good" aria-label={t("task.completed")} />}
              <span className="truncate">{tx(thread.task_name)}</span>
            </p>
          )}
          <div className="mt-1 flex min-w-0 items-start gap-2">
            <p className="line-clamp-2 min-w-0 flex-1 text-xs leading-snug text-ink-3">
              <span className="font-medium text-ink-2">{(last.author_name ?? t("comms.unknownAuthor")).split(" ")[0]}:</span> {tx(last.text)}
            </p>
            <span title={t("comms.messages", { n: thread.comment_count })} className="tabular mt-0.5 inline-flex shrink-0 items-center gap-0.5 rounded-full bg-surface-muted px-1.5 py-px text-[10.5px] font-medium text-ink-2">
              <MessagesSquare size={10} /> {thread.comment_count}
            </span>
          </div>
        </div>
      </button>
    </motion.li>
  );
}

/* ---------- conversation ---------- */
function Conversation({ thread, fallback, onBack, onOpenTask }: {
  thread: [string, string];
  /** list row of the selected thread: shown in the header while the messages load */
  fallback: CommsThread | undefined;
  onBack: (() => void) | null;
  onOpenTask: () => void;
}) {
  const { t } = useI18n();
  const tx = useAsanaText();
  const { data, error, refetch } = useTaskComments(thread[0], thread[1]);
  const head = data ?? fallback;
  const scroller = useRef<HTMLDivElement>(null);

  // newest message last: open the conversation at the bottom
  useEffect(() => {
    const el = scroller.current;
    if (el && data) el.scrollTop = el.scrollHeight;
  }, [data]);

  return (
    <motion.section
      key={thread.join(":")}
      initial={{ opacity: 0, x: 8 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.2 }}
      aria-label={head ? tx(head.task_name) : undefined}
      className="card flex min-h-0 min-w-0 flex-col overflow-hidden lg:h-full"
    >
      <header className="border-b border-line px-4 py-3 sm:px-5">
        {onBack && (
          <button type="button" onClick={onBack} className="-ml-1 mb-2 inline-flex items-center gap-1 text-xs text-ink-3 hover:text-ink">
            <ArrowLeft size={14} /> {t("comms.back")}
          </button>
        )}
        {head ? (
          <>
            <div className="flex min-w-0 items-start gap-3">
              <div className="min-w-0 flex-1">
                <h2 className={cn("text-base leading-snug font-medium tracking-tight sm:text-lg", head.completed && "text-ink-3")}>
                  {head.completed && <CheckCircle2 size={15} className="mr-1.5 inline -translate-y-px text-good" aria-label={t("task.completed")} />}
                  {tx(head.task_name)}
                </h2>
                <p className="mt-0.5 truncate text-xs text-ink-3">
                  <span className="font-medium text-ink-2">{head.partner_name}</span>
                  {head.owner_name && <> · {t("comms.manager", { name: head.owner_name })}</>}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button type="button" className="btn btn-ghost h-8 px-2.5 text-xs" onClick={onOpenTask} title={t("comms.openTask")}>
                  <PanelTopOpen size={13} /> <span className="hidden sm:inline">{t("comms.openTask")}</span>
                </button>
                {data?.permalink_url && (
                  <a href={data.permalink_url} target="_blank" rel="noreferrer noopener" className="btn btn-ghost h-8 px-2.5 text-xs" title={t("comms.openInAsana")}>
                    <ExternalLink size={13} /> <span className="hidden sm:inline">{t("comms.openInAsana")}</span>
                  </a>
                )}
              </div>
            </div>
            {head.badges.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {head.badges.map((b) => <AsanaPill key={b.name + b.value} color={b.color} title={tx(b.name)}>{tx(b.value)}</AsanaPill>)}
              </div>
            )}
          </>
        ) : (
          <div className="grid gap-2"><Skeleton className="h-6 w-2/3" /><Skeleton className="h-4 w-1/3" /></div>
        )}
      </header>

      <div ref={scroller} className="scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 sm:px-5">
        {error ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : !data ? (
          <div className="grid gap-4">
            <Skeleton className="h-14 w-3/4" />
            <Skeleton className="ml-auto h-10 w-2/3" />
            <Skeleton className="h-16 w-4/5" />
          </div>
        ) : data.comments.length === 0 ? (
          <EmptyState title={t("comms.emptyTitle")} />
        ) : (
          <CommentTimeline comments={data.comments} />
        )}
      </div>

      <footer className="flex items-center gap-2 border-t border-line px-4 py-2.5 text-[11.5px] text-ink-3 sm:px-5">
        <Info size={13} className="shrink-0" />
        <span className="min-w-0 flex-1">{t("comms.readOnly")}</span>
        {data?.permalink_url && (
          <a href={data.permalink_url} target="_blank" rel="noreferrer noopener" className="shrink-0 font-medium text-ink-2 underline decoration-ink-3 underline-offset-2 hover:text-ink">
            {t("comms.replyInAsana")}
          </a>
        )}
      </footer>
    </motion.section>
  );
}

/* ---------- inbox ---------- */
/**
 * Conversations inbox: filters, a paged thread list and the open conversation (+ the task dialog).
 *
 * - `projectGid`: only that partner project's conversations; the partner filter is hidden.
 * - `embedded`: for a tab inside another page. No page header, so the search box sits in the filter
 *   row next to a compact stat line, and the panes are a little shorter.
 */
export function CommsInbox({ projectGid, embedded = false }: { projectGid?: string; embedded?: boolean }) {
  const { t } = useI18n();
  const { isDesktop, patch, project, days, page, openThread, openTask, list, phoneThread } = useInbox(projectGid);
  const data = list.data;
  const items = useMemo(() => data?.items ?? [], [data]);
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  // Desktop shows the newest conversation of the page when none is picked; phones show the list first.
  // A picked conversation stays open while paging through the list.
  const selected: [string, string] | null = openThread ?? (isDesktop && items[0] ? [items[0].project_gid, items[0].task_gid] : null);
  const selectedKey = selected?.join(":");
  const selectedRow = items.find((it) => threadKey(it) === selectedKey);

  const root = useRef<HTMLDivElement>(null);
  const listScroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!phoneThread) return;
    if (embedded) root.current?.scrollIntoView({ block: "start" });
    else window.scrollTo({ top: 0 });
  }, [phoneThread, selectedKey, embedded]);

  // a new page starts at its top
  useEffect(() => {
    listScroller.current?.scrollTo({ top: 0 });
  }, [page]);

  // a page past the end (fewer results, stale link): go to the last page
  useEffect(() => {
    if (data && !list.isPlaceholderData && page > pages) patch({ page: pages > 1 ? String(pages) : null });
  }, [data, list.isPlaceholderData, page, pages, patch]);

  const partnerOptions = useMemo<SelectOption<string>[]>(() => {
    const partners = data?.partners ?? [];
    return [
      { value: "", label: t("comms.allPartners"), hint: number(partners.reduce((s, p) => s + p.threads, 0)), icon: <Users size={14} /> },
      ...partners.map((p) => ({
        value: p.gid,
        label: p.partner_name,
        text: `${p.partner_name} ${p.owner_name ?? ""}`,
        hint: p.threads ? number(p.threads) : undefined,
      })),
    ];
  }, [data?.partners, t]);

  const noData = data && data.stats.projects === 0;
  // nothing to filter: no comments at all (or, locked to one project, none in that project)
  const noComments = data && !noData && (!project || !!projectGid) && data.stats.comments === 0;
  const showFilters = !noData && !(embedded && noComments);

  return (
    <div ref={root} className={cn(embedded && "scroll-mt-24")}>
      {!phoneThread && showFilters && (
        <div className={cn("flex flex-wrap items-center gap-2", !embedded && "mt-4")}>
          {embedded && <CommsSearch className="w-full sm:w-64" />}
          {!projectGid && (
            <Select
              value={project}
              onChange={(v) => patch({ partner: v || null, thread: null, page: null })}
              options={partnerOptions}
              ariaLabel={t("comms.partner")}
              searchable
              active={!!project}
              icon={<Users size={14} />}
              className="w-full sm:w-64"
            />
          )}
          <div aria-label={t("comms.window")} className="max-w-full overflow-x-auto no-scrollbar">
            <Segmented
              layoutId={embedded ? "comms-window-embedded" : "comms-window"}
              size="sm"
              value={days}
              onChange={(v) => patch({ days: v === "all" ? null : v, page: null })}
              options={WINDOWS.map((w) => ({ value: w, label: t(`comms.window.${w}`) }))}
            />
          </div>
          {embedded && data && (
            <p className="tabular text-xs text-ink-3 sm:ml-auto">
              {t("comms.statLine", { threads: number(data.stats.threads), recent: number(data.stats.comments_7d) })}
            </p>
          )}
        </div>
      )}

      {list.error ? (
        <div className="card mt-4"><ErrorState error={list.error} onRetry={() => void list.refetch()} /></div>
      ) : noData ? (
        <div className={cn("card", !embedded && "mt-4")}>
          <EmptyState
            title={t("comms.noDataTitle")}
            body={t("comms.noDataBody")}
            action={<Link to="/deals" className="btn btn-ghost mt-2 h-9 px-3 text-sm">{t("comms.goToBoard")}</Link>}
          />
        </div>
      ) : noComments ? (
        <div className={cn("card", !embedded && "mt-4")}>
          <EmptyState title={t("comms.emptyTitle")} body={t(projectGid ? "comms.emptyProjectBody" : "comms.emptyBody")} />
        </div>
      ) : (
        <div
          className={cn(
            "grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]",
            !(embedded && phoneThread) && "mt-4",
            embedded ? "lg:h-[calc(100dvh-280px)] lg:max-h-190 lg:min-h-120" : "lg:h-[calc(100dvh-300px)] lg:min-h-130",
          )}
        >
          {/* thread list */}
          {!phoneThread && (
            <nav aria-label={t("comms.list")} className="card flex min-h-0 min-w-0 flex-col overflow-hidden">
              <div ref={listScroller} className={cn("scrollbar-thin min-h-0 flex-1 p-1.5 lg:overflow-y-auto", list.isPlaceholderData && "opacity-60 transition-opacity")}>
                {!data ? (
                  <div className="grid gap-2 p-1.5">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-18.5" />)}</div>
                ) : items.length === 0 ? (
                  <EmptyState title={t("comms.noMatch")} body={t(projectGid ? "comms.noMatchProjectBody" : "comms.noMatchBody")} />
                ) : (
                  <ol className="grid gap-0.5">
                    {items.map((it, i) => (
                      <ThreadRow
                        key={threadKey(it)}
                        thread={it}
                        i={i}
                        selected={threadKey(it) === selectedKey}
                        showPartner={!project}
                        onSelect={() => patch({ thread: threadKey(it) })}
                      />
                    ))}
                  </ol>
                )}
              </div>
              {data && (
                <Pagination
                  page={Math.min(page, pages)}
                  size={PAGE_SIZE}
                  total={data.total}
                  onPage={(p) => patch({ page: p > 1 ? String(p) : null })}
                  className="shrink-0"
                />
              )}
            </nav>
          )}

          {/* conversation */}
          {selected ? (
            <Conversation
              key={selectedKey}
              thread={selected}
              fallback={selectedRow}
              onBack={isDesktop ? null : () => patch({ thread: null })}
              onOpenTask={() => patch({ task: selectedKey ?? null })}
            />
          ) : (
            isDesktop && (
              <div className="card grid min-h-0 place-items-center">
                <EmptyState title={t("comms.pickTitle")} body={t("comms.pickBody")} />
              </div>
            )
          )}
        </div>
      )}

      {data && !noData && !noComments && !phoneThread && (
        <p className="mt-3 flex items-center gap-1.5 text-[11.5px] text-ink-3 lg:hidden">
          <Info size={12} className="shrink-0" /> {t("comms.readOnly")}
        </p>
      )}

      <AnimatePresence>
        {openTask && (
          <TaskDialog key={openTask.join(":")} projectGid={openTask[0]} gid={openTask[1]} onClose={() => patch({ task: null })} />
        )}
      </AnimatePresence>
    </div>
  );
}
