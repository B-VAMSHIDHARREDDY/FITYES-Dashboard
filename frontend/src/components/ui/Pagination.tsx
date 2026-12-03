import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/cn";

import { Select } from "./Select";

export const PAGE_SIZES = [12, 24, 48] as const;

/** 1 … 4 5 [6] 7 8 … 12: always first/last and two neighbours of the current page. */
function pageList(current: number, pages: number): (number | "…")[] {
  const out: (number | "…")[] = [];
  for (let p = 1; p <= pages; p++) {
    if (p === 1 || p === pages || Math.abs(p - current) <= 2) out.push(p);
    else if (out[out.length - 1] !== "…") out.push("…");
  }
  return out;
}

/**
 * Page navigation shared by every list: "Rows per page", "21–40 of 133", first/prev/numbers/next/last.
 * Renders nothing when everything fits on one page and no size switch is offered.
 * Phones show "Page 3 of 8" instead of the numbered list.
 */
export function Pagination({ page, size, total, onPage, onSize, sizes = PAGE_SIZES, className }: {
  page: number;
  size: number;
  total: number;
  onPage: (page: number) => void;
  /** omit to hide the page-size switch */
  onSize?: (size: number) => void;
  sizes?: readonly number[];
  className?: string;
}) {
  const { t } = useI18n();
  const pages = Math.max(1, Math.ceil(total / size));
  if (pages <= 1 && (!onSize || total <= Math.min(...sizes))) return null;
  const from = total ? (page - 1) * size + 1 : 0;
  const to = Math.min(page * size, total);
  const nav = (p: number, label: string, Icon: typeof ChevronLeft, disabled: boolean) => (
    <button type="button" className="icon-btn size-8" disabled={disabled} onClick={() => onPage(p)} aria-label={label} title={label}>
      <Icon size={15} />
    </button>
  );

  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line px-4 py-3", className)}>
      {onSize && (
        <div className="flex items-center gap-2 text-xs text-ink-3">
          {t("pager.perPage")}
          <Select<number> size="sm" value={size} onChange={onSize} ariaLabel={t("pager.perPage")} className="w-[4.5rem]"
            options={sizes.map((s) => ({ value: s, label: String(s) }))} />
        </div>
      )}
      <p className="tabular text-xs text-ink-3">{t("pager.range", { from, to, total })}</p>

      <nav className="flex w-full items-center justify-between gap-1 sm:ml-auto sm:w-auto sm:justify-start" aria-label={t("pager.label")}>
        <span className="flex items-center gap-1">
          {nav(1, t("pager.first"), ChevronsLeft, page <= 1)}
          {nav(page - 1, t("common.prev"), ChevronLeft, page <= 1)}
        </span>
        <span className="tabular text-xs text-ink-2 sm:hidden">{t("common.page", { page, pages })}</span>
        <span className="hidden items-center gap-1 sm:flex">
          {pageList(page, pages).map((p, i) =>
            p === "…" ? (
              <span key={`gap${i}`} className="px-1 text-xs text-ink-3">…</span>
            ) : (
              <button
                key={p}
                type="button"
                onClick={() => onPage(p)}
                aria-current={p === page ? "page" : undefined}
                className={cn(
                  "tabular h-8 min-w-8 rounded-full px-2 text-xs font-medium transition-colors",
                  p === page ? "bg-brand text-brand-ink" : "text-ink-2 hover:bg-surface-muted hover:text-ink",
                )}
              >
                {p}
              </button>
            ),
          )}
        </span>
        <span className="flex items-center gap-1">
          {nav(page + 1, t("common.next"), ChevronRight, page >= pages)}
          {nav(pages, t("pager.last"), ChevronsRight, page >= pages)}
        </span>
      </nav>
    </div>
  );
}

/**
 * Client-side paging for lists that are already loaded in full. Goes back to page 1 whenever `resetKey`
 * changes (e.g. a filter or search), and clamps the page when the list shrinks.
 */
export function usePaged<T>(items: readonly T[], { size: initialSize = PAGE_SIZES[0], resetKey }: { size?: number; resetKey?: unknown } = {}) {
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(initialSize);
  useEffect(() => setPage(1), [resetKey, size]);
  const pages = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(page, pages);
  const slice = useMemo(() => items.slice((current - 1) * size, current * size), [items, current, size]);
  return {
    items: slice,
    pager: { page: current, size, total: items.length, onPage: setPage, onSize: setSize },
  };
}
