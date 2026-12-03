import { motion } from "framer-motion";
import { Fragment } from "react";

import { Linkified, useAsanaText } from "@/features/deals/partners/asana";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/cn";
import { clock, initials, longDate, relativeTime } from "@/lib/format";

import type { CommentRole, CommsComment } from "./api";

const ROLE_STYLE: Record<CommentRole, string> = {
  manager: "bg-brand text-brand-ink",
  partner: "bg-ink text-surface-solid",
  other: "bg-surface-muted text-ink-2 ring-1 ring-line",
};

/** Initials avatar, coloured by who wrote: partner manager (brand), partner (ink), anyone else (muted). */
export function AuthorAvatar({ name, role, size = 28 }: { name: string | null; role: CommentRole; size?: number }) {
  return (
    <span
      aria-hidden
      title={name ?? undefined}
      className={cn("inline-grid shrink-0 place-items-center rounded-full font-semibold", ROLE_STYLE[role])}
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      {name ? initials(name) : "?"}
    </span>
  );
}

const dayKey = (iso: string) => new Date(iso).toDateString();

function useDayLabel() {
  const { t } = useI18n();
  return (iso: string) => {
    const key = dayKey(iso);
    const today = new Date();
    if (key === today.toDateString()) return t("comms.today");
    today.setDate(today.getDate() - 1);
    if (key === today.toDateString()) return t("comms.yesterday");
    return longDate(iso);
  };
}

/**
 * Comments of one Asana task, oldest first.
 *  - `chat`: a conversation with day separators; partner-manager messages on the right, like the sender's side.
 *  - `list`: a compact list (author, relative time, text) for the task popup.
 */
export function CommentTimeline({ comments, variant = "chat" }: { comments: CommsComment[]; variant?: "chat" | "list" }) {
  const { t } = useI18n();
  const tx = useAsanaText();
  const dayLabel = useDayLabel();
  const author = (c: CommsComment) => c.author_name ?? t("comms.unknownAuthor");
  const when = (iso: string) => `${longDate(iso)}, ${clock(new Date(iso))}`;

  if (variant === "list") {
    return (
      <ol className="grid gap-3.5">
        {comments.map((c) => (
          <li key={c.gid} className="flex min-w-0 gap-2.5">
            <AuthorAvatar name={c.author_name} role={c.role} size={26} />
            <div className="min-w-0 flex-1">
              <p className="flex min-w-0 items-baseline gap-1.5 text-xs">
                <span className="truncate font-medium text-ink">{author(c)}</span>
                <time dateTime={c.created_at} title={when(c.created_at)} className="shrink-0 text-ink-3">{relativeTime(c.created_at)}</time>
              </p>
              <p className="mt-0.5 text-sm leading-relaxed break-words whitespace-pre-wrap text-ink-2"><Linkified text={tx(c.text)} /></p>
            </div>
          </li>
        ))}
      </ol>
    );
  }

  return (
    <ol className="grid gap-3">
      {comments.map((c, i) => {
        const newDay = i === 0 || dayKey(comments[i - 1].created_at) !== dayKey(c.created_at);
        const sameAuthor = !newDay && comments[i - 1].author_name === c.author_name;
        const mine = c.role === "manager";
        return (
          <Fragment key={c.gid}>
            {newDay && (
              <li aria-hidden className="flex items-center gap-3 py-1 text-[11px] text-ink-3">
                <span className="h-px flex-1 bg-line" />
                {dayLabel(c.created_at)}
                <span className="h-px flex-1 bg-line" />
              </li>
            )}
            <motion.li
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(i, 10) * 0.02, duration: 0.22 }}
              className={cn("flex min-w-0 items-start gap-2", mine && "flex-row-reverse", sameAuthor && "-mt-1.5")}
            >
              {sameAuthor ? <span className="w-7 shrink-0" /> : <AuthorAvatar name={c.author_name} role={c.role} />}
              <div className={cn("flex max-w-[85%] min-w-0 flex-col sm:max-w-[75%]", mine && "items-end")}>
                {!sameAuthor && (
                  <p className={cn("mb-1 flex max-w-full min-w-0 items-baseline gap-1.5 px-1 text-[11px] text-ink-3", mine && "flex-row-reverse")}>
                    <span className="truncate font-medium text-ink-2">{author(c)}</span>
                    {c.role !== "other" && <span className="hidden shrink-0 sm:inline">{t(`comms.role.${c.role}`)}</span>}
                  </p>
                )}
                <div
                  className={cn(
                    "max-w-full rounded-2xl px-3.5 py-2 text-sm leading-relaxed break-words whitespace-pre-wrap text-ink",
                    mine ? "rounded-tr-md bg-brand-soft" : "rounded-tl-md bg-surface-muted",
                    sameAuthor && (mine ? "rounded-tr-2xl" : "rounded-tl-2xl"),
                  )}
                >
                  <Linkified text={tx(c.text)} />
                  <time dateTime={c.created_at} title={when(c.created_at)} className="ml-2 inline-block translate-y-0.5 text-[10.5px] whitespace-nowrap text-ink-3">
                    {clock(new Date(c.created_at))}
                  </time>
                </div>
              </div>
            </motion.li>
          </Fragment>
        );
      })}
    </ol>
  );
}
