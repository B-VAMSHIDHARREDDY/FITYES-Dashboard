import { motion } from "framer-motion";
import { CalendarDays, CheckCircle2, Circle, ExternalLink, FileText, FolderKanban, ListTree, MessagesSquare, User, X } from "lucide-react";
import { type ReactNode, useEffect } from "react";

import { usePartnerTask } from "@/api/hooks";
import { ErrorState, Pill, Skeleton } from "@/components/ui";
import { useTaskComments } from "@/features/comms/api";
import { CommentTimeline } from "@/features/comms/CommentTimeline";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/cn";
import { longDate, relativeTime } from "@/lib/format";
import { sound } from "@/lib/sound";

import { AsanaPill, asanaDay, isOverdue, Linkified, useAsanaText } from "./asana";

function Meta({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-start gap-2.5">
      <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-surface-muted text-ink-2">{icon}</span>
      <div className="min-w-0">
        <p className="label">{label}</p>
        <div className="truncate text-sm font-medium">{children}</div>
      </div>
    </div>
  );
}

function FieldValue({ type, value, color }: { type: string | null; value: string; color: string | null }) {
  if (type === "enum" || type === "multi_enum") return <AsanaPill color={color} title={value}>{value}</AsanaPill>;
  const day = type === "date" ? asanaDay(value) : null;
  if (day) return <>{longDate(day)}</>;
  return <span className="break-words whitespace-pre-wrap"><Linkified text={value} /></span>;
}

/** Comments from Asana, oldest first (newest last, like the task's activity feed). Hidden when there are none. */
function TaskComments({ projectGid, gid, permalink }: { projectGid: string; gid: string; permalink: string | null }) {
  const { t } = useI18n();
  const { data } = useTaskComments(projectGid, gid);
  if (!data?.comments.length) return null;
  return (
    <section className="mt-5">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="label flex items-center gap-1.5"><MessagesSquare size={12} /> {t("comms.task.comments")} · {data.comments.length}</h3>
        {permalink && (
          <a href={permalink} target="_blank" rel="noreferrer noopener" className="ml-auto text-xs text-ink-3 underline decoration-line underline-offset-2 hover:text-ink">
            {t("comms.replyInAsana")}
          </a>
        )}
      </div>
      <div className="rounded-2xl border border-line p-3.5">
        <CommentTimeline comments={data.comments} variant="list" />
      </div>
    </section>
  );
}

/** Task popup: everything synced for one Asana task, with a link to edit it in Asana. */
export function TaskDialog({ projectGid, gid, onClose }: { projectGid: string; gid: string; onClose: () => void }) {
  const { t } = useI18n();
  const tx = useAsanaText();
  const { data: task, isLoading, error, refetch } = usePartnerTask(projectGid, gid);

  useEffect(() => sound.whoosh(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  useEffect(() => {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
    };
  }, []);

  const overdue = task ? isOverdue(task.due_on, task.completed) : false;

  return (
    <>
      <motion.div className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
      <div className="pointer-events-none fixed inset-0 z-50 grid place-items-end sm:place-items-center sm:p-6">
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={task?.name ?? t("pb.title")}
          className="pointer-events-auto flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-line bg-surface-solid shadow-2xl sm:max-h-[86dvh] sm:max-w-2xl sm:rounded-3xl"
          initial={{ opacity: 0, y: 24, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 24, scale: 0.98 }}
          transition={{ type: "spring", damping: 30, stiffness: 340 }}
        >
          <header className="flex items-center gap-2 border-b border-line px-4 py-3 sm:px-5">
            {task ? (
              <Pill tone={task.completed ? "good" : "neutral"} className="shrink-0">
                {task.completed ? <CheckCircle2 size={12} /> : <Circle size={12} />}
                {t(task.completed ? "task.completed" : "task.open")}
              </Pill>
            ) : (
              <Skeleton className="h-5 w-20" />
            )}
            <span className="min-w-0 flex-1 truncate text-xs text-ink-3">{task?.project.name}</span>
            {task?.permalink_url && (
              <a href={task.permalink_url} target="_blank" rel="noreferrer noopener" className="btn btn-ghost h-8 shrink-0 px-2.5 text-xs">
                <ExternalLink size={13} /> <span className="hidden sm:inline">{t("task.openInAsana")}</span>
              </a>
            )}
            <button className="icon-btn shrink-0" onClick={onClose} aria-label={t("common.close")}><X size={16} /></button>
          </header>

          <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5 sm:py-5">
            {error ? (
              <ErrorState error={error} onRetry={() => void refetch()} />
            ) : isLoading || !task ? (
              <div className="grid gap-3">
                <Skeleton className="h-8 w-3/4" />
                <Skeleton className="h-20" />
                <Skeleton className="h-40" />
              </div>
            ) : (
              <>
                <h2 className={cn("text-xl font-medium tracking-tight sm:text-2xl", task.completed && "text-ink-3 line-through decoration-1")}>{tx(task.name)}</h2>
                {task.badges.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {task.badges.map((b) => <AsanaPill key={b.name + b.value} color={b.color} title={tx(b.name)}>{tx(b.value)}</AsanaPill>)}
                  </div>
                )}

                <div className="mt-5 grid grid-cols-1 gap-4 rounded-2xl border border-line p-4 sm:grid-cols-2">
                  <Meta icon={<User size={14} />} label={t("task.assignee")}>
                    {task.assignee_name ?? <span className="font-normal text-ink-3">{t("task.noAssignee")}</span>}
                  </Meta>
                  <Meta icon={<CalendarDays size={14} />} label={t("task.due")}>
                    {task.due_on ? (
                      <span className={cn(overdue && "text-bad")}>{longDate(task.due_on)}{overdue && ` · ${t("pb.overdue")}`}</span>
                    ) : (
                      <span className="font-normal text-ink-3">{t("task.noDue")}</span>
                    )}
                  </Meta>
                  <Meta icon={<FolderKanban size={14} />} label={t("task.partner")}>
                    {task.project.permalink_url ? (
                      <a href={task.project.permalink_url} target="_blank" rel="noreferrer noopener" className="hover:underline" title={t("task.openProject")}>
                        {task.partner_name}
                      </a>
                    ) : (
                      task.partner_name
                    )}
                    {task.project.owner_name && <span className="font-normal text-ink-3"> · {task.project.owner_name}</span>}
                  </Meta>
                  <Meta icon={<ListTree size={14} />} label={t("task.section")}>{task.section_name ? tx(task.section_name) : "—"}</Meta>
                </div>

                <section className="mt-5">
                  <h3 className="label mb-1.5">{t("task.description")}</h3>
                  {task.notes ? (
                    <p className="text-sm leading-relaxed whitespace-pre-wrap text-ink-2"><Linkified text={tx(task.notes)} /></p>
                  ) : (
                    <p className="text-sm text-ink-3">{t("task.noDescription")}</p>
                  )}
                </section>

                {task.fields.length > 0 && (
                  <section className="mt-5">
                    <h3 className="label mb-1.5">{t("task.fields")}</h3>
                    <dl className="divide-y divide-line rounded-2xl border border-line">
                      {task.fields.map((f) => (
                        <div key={f.gid + f.value} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-center gap-3 px-3.5 py-2 text-sm">
                          <dt className="truncate text-ink-3" title={tx(f.name)}>{tx(f.name)}</dt>
                          <dd className="min-w-0"><FieldValue type={f.type} value={tx(f.value)} color={f.color} /></dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                )}

                {task.attachment_list.length > 0 && (
                  <section className="mt-5">
                    <h3 className="label mb-1.5">{t("task.attachments")}</h3>
                    <ul className="grid gap-1.5 sm:grid-cols-2">
                      {task.attachment_list.map((a, i) => {
                        const body = (
                          <>
                            <FileText size={14} className="shrink-0 text-ink-3" />
                            <span className="min-w-0 flex-1 truncate">{a.name ?? "—"}</span>
                            {a.url && <ExternalLink size={12} className="shrink-0 text-ink-3" />}
                          </>
                        );
                        const cls = "flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-sm";
                        return (
                          <li key={i}>
                            {a.url ? (
                              <a href={a.url} target="_blank" rel="noreferrer noopener" className={cn(cls, "hover:border-ink-3")}>{body}</a>
                            ) : (
                              <span className={cls}>{body}</span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                )}

                {task.num_subtasks > 0 && (
                  <p className="mt-5 flex items-center gap-2 text-sm text-ink-3">
                    <ListTree size={14} /> {t("task.subtasksHint", { n: task.num_subtasks })}
                  </p>
                )}

                <TaskComments projectGid={projectGid} gid={gid} permalink={task.permalink_url} />

                <p className="mt-6 text-xs text-ink-3">
                  {task.completed_at && <>{t("task.completedOn", { date: longDate(task.completed_at) })} · </>}
                  {task.modified_at && t("task.updated", { time: relativeTime(task.modified_at) })}
                </p>
              </>
            )}
          </div>
        </motion.div>
      </div>
    </>
  );
}
