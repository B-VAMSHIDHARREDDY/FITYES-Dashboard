import { motion } from "framer-motion";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight, Pencil, Search, X } from "lucide-react";
import { type MouseEvent, useDeferredValue, useMemo, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";

import { usePartners } from "@/api/hooks";
import type { Partner } from "@/api/types";
import { SubBar } from "@/components/layout/SubBar";
import { AnimatedNumber } from "@/components/ui/AnimatedNumber";
import { DatePicker, EmptyState, ErrorState, Pagination, Segmented, Select, Skeleton, stagger } from "@/components/ui";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/cn";
import { longDate } from "@/lib/format";

import { COLS, type Field, isFieldMissing, isMissing, MissingCell, today } from "./partnerFields";
import { useSessionState } from "./useSessionState";

type Status = "all" | "complete" | "missing";
type Sort = { key: Field; dir: "asc" | "desc" };

const SIZES = [20, 50, 100] as const; // first entry is the default

/** Clicks on the inline editors (and the date picker rendered in a portal) must not open the partner. */
function isInteractive(e: MouseEvent<HTMLElement>) {
  const target = e.target as HTMLElement;
  if (!e.currentTarget.contains(target)) return true;
  if (target.closest("a,button,input,select,textarea,label,form,[role=dialog],[role=listbox]")) return true;
  return !!window.getSelection()?.toString(); // selecting text to copy it
}

/* ---------- page ---------- */
export default function PartnersPage() {
  const { t } = useI18n();
  const { data, isLoading, isError, error, refetch } = usePartners();
  const navigate = useNavigate();
  const open = (id: number) => (e: MouseEvent<HTMLElement>) => {
    if (!isInteractive(e)) navigate(`/partners/${id}`);
  };
  const nameLink = (p: Partner) => (
    <Link to={`/partners/${p.id}`} className="decoration-brand-text underline-offset-2 hover:text-brand-text hover:underline">
      {p.name}
    </Link>
  );
  const openLink = (p: Partner) => (
    <Link to={`/partners/${p.id}`} className="icon-btn size-8 shrink-0" aria-label={t("pd.open", { name: isFieldMissing(p, "name") ? t("pd.unnamed") : p.name })}
      title={t("pd.openShort")}>
      <ChevronRight size={15} />
    </Link>
  );

  const [status, setStatus] = useSessionState<Status>("partners.status", "all");
  const [field, setField] = useSessionState<Field | "">("partners.field", "");
  const [city, setCity] = useSessionState("partners.city", "");
  const [from, setFrom] = useSessionState("partners.from", "");
  const [to, setTo] = useSessionState("partners.to", "");
  const [q, setQ] = useSessionState("partners.q", "");
  const [sort, setSort] = useSessionState<Sort>("partners.sort", { key: "invoice_paid_at", dir: "desc" });
  const query = useDeferredValue(q.trim().toLowerCase());

  const all = useMemo(() => data?.items ?? [], [data]);
  const missingCount = all.filter(isMissing).length;
  const lastPaid = all.reduce<string | null>((m, p) => (p.invoice_paid_at && (!m || p.invoice_paid_at > m) ? p.invoice_paid_at : m), null);
  const cities = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of all) if (p.city) counts.set(p.city, (counts.get(p.city) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0], "de"));
  }, [all]);

  const filtersActive = status !== "all" || field || city || from || to || q;
  const resetFilters = () => {
    setStatus("all");
    setField("");
    setCity("");
    setFrom("");
    setTo("");
    setQ("");
  };

  const rows = useMemo(() => {
    const out = all.filter((p) => {
      if (status === "missing" && !isMissing(p)) return false;
      if (status === "complete" && isMissing(p)) return false;
      if (field && !isFieldMissing(p, field)) return false;
      if (city && p.city !== city) return false;
      if (from && (!p.invoice_paid_at || p.invoice_paid_at < from)) return false;
      if (to && (!p.invoice_paid_at || p.invoice_paid_at > to)) return false;
      if (query && ![p.name, p.email, p.street, p.postal_code, p.city].some((v) => v?.toLowerCase().includes(query))) return false;
      return true;
    });
    const dir = sort.dir === "asc" ? 1 : -1;
    return out.sort((a, b) => {
      const av = isFieldMissing(a, sort.key) ? null : a[sort.key];
      const bv = isFieldMissing(b, sort.key) ? null : b[sort.key];
      if (av === bv) return 0;
      if (av === null) return 1; // missing values always last
      if (bv === null) return -1;
      return String(av).localeCompare(String(bv), "de", { numeric: true }) * dir;
    });
  }, [all, status, field, city, from, to, query, sort]);

  // Pagination: any filter/sort/size change jumps back to page 1; edits that shrink the list clamp the page.
  const [size, setSize] = useSessionState<number>("partners.size", SIZES[0]);
  const viewKey = JSON.stringify([status, field, city, from, to, query, sort, size]);
  const [pageState, setPageState] = useSessionState("partners.page", { key: viewKey, page: 1 });
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const page = Math.min(pageState.key === viewKey ? pageState.page : 1, pages);
  const pageRows = rows.slice((page - 1) * size, page * size);
  const tableTop = useRef<HTMLDivElement>(null);
  const goToPage = (p: number) => {
    setPageState({ key: viewKey, page: Math.min(Math.max(p, 1), pages) });
    tableTop.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const toggleSort = (key: Field) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "invoice_paid_at" ? "desc" : "asc" }));

  const tiles = [
    { label: t("partners.total"), value: all.length, accent: false },
    { label: t("partners.complete"), value: all.length - missingCount, accent: false },
    { label: t("partners.incomplete"), value: missingCount, accent: missingCount > 0 },
  ];

  return (
    <>
      <SubBar crumbs={[{ label: t("crumb.workspace"), to: "/" }, { label: t("nav.partners") }]} />
      <div className="mt-6">
        <h1 className="text-2xl font-medium tracking-tight sm:text-[2rem]">{t("partners.title")}</h1>
        <p className="mt-1 text-sm text-ink-3">{t("partners.subtitle")}</p>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((tile, i) => (
          <motion.div key={tile.label} {...stagger(i)} className="card min-w-0 p-3.5 sm:p-4">
            <p className="truncate text-xs text-ink-3" title={tile.label}>{tile.label}</p>
            <p className={cn("tabular mt-2 text-2xl font-medium sm:text-3xl", tile.accent && "text-brand-text")}>
              {isLoading ? "–" : <AnimatedNumber value={tile.value} format={(n) => String(Math.round(n))} />}
            </p>
          </motion.div>
        ))}
        <motion.div {...stagger(3)} className="card min-w-0 p-3.5 sm:p-4">
          <p className="truncate text-xs text-ink-3">{t("partners.lastPaid")}</p>
          <p className="tabular mt-2.5 text-xl font-medium whitespace-nowrap sm:mt-2 sm:text-3xl">{lastPaid ? longDate(lastPaid) : "–"}</p>
        </motion.div>
      </div>

      <motion.section {...stagger(4)} ref={tableTop} className="card mt-4 scroll-mt-4 overflow-hidden">
        {/* filters */}
        <div className="grid gap-3 p-3.5 sm:p-4">
          <div className="flex flex-wrap items-center gap-3">
            <Segmented<Status>
              layoutId="partners-status"
              value={status}
              onChange={setStatus}
              options={[
                { value: "all", label: t("partners.filter.all") },
                { value: "complete", label: t("partners.filter.complete") },
                { value: "missing", label: `${t("partners.filter.missing")} · ${missingCount}` },
              ]}
            />
            <div className="relative ml-auto w-full sm:w-72">
              <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" />
              <input className="field w-full pl-9" placeholder={t("partners.search")} value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </div>

          {/* phones: a 2-column grid of filters; from sm they flow inline */}
          <div className="grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap">
            <div className="grid min-w-0 grid-cols-1 gap-1">
              <span className="label">{t("partners.filter.field")}</span>
              <Select<Field | "">
                value={field}
                onChange={setField}
                ariaLabel={t("partners.filter.field")}
                active={field !== ""}
                className="w-full sm:w-56"
                options={[
                  { value: "", label: t("partners.filter.anyField"), hint: missingCount },
                  ...COLS.map((c) => {
                    const n = all.filter((p) => isFieldMissing(p, c.key)).length;
                    return { value: c.key, label: t(c.label), hint: n, disabled: !n };
                  }),
                ]}
              />
            </div>
            <div className="grid min-w-0 grid-cols-1 gap-1">
              <span className="label">{t("partners.col.city")}</span>
              <Select<string>
                value={city}
                onChange={setCity}
                ariaLabel={t("partners.col.city")}
                active={city !== ""}
                className="w-full sm:w-56"
                options={[
                  { value: "", label: t("partners.filter.allCities"), hint: cities.length },
                  ...cities.map(([c, n]) => ({ value: c, label: c, hint: n })),
                ]}
              />
            </div>
            <div className="grid min-w-0 grid-cols-1 gap-1">
              <span className="label">{t("partners.filter.paidFrom")}</span>
              <DatePicker value={from} onChange={setFrom} max={to || today()} ariaLabel={t("partners.filter.paidFrom")} className="w-full sm:w-44" />
            </div>
            <div className="grid min-w-0 grid-cols-1 gap-1">
              <span className="label">{t("partners.filter.paidTo")}</span>
              <DatePicker value={to} onChange={setTo} min={from || undefined} max={today()} ariaLabel={t("partners.filter.paidTo")} className="w-full sm:w-44" />
            </div>
            {filtersActive && (
              <button type="button" className="btn btn-ghost justify-center" onClick={resetFilters}>
                <X size={14} /> {t("partners.filter.reset")}
              </button>
            )}
            <p className="tabular col-span-2 text-xs text-ink-3 sm:col-span-1 sm:ml-auto">{t("partners.shown", { n: rows.length, total: all.length })}</p>
          </div>

          {missingCount > 0 && (
            <p className="flex items-center gap-1.5 text-xs text-ink-3">
              <Pencil size={12} /> {t("partners.editHint")}
            </p>
          )}
        </div>

        {isError ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : (
          <>
          {/* phones / small tablets: one card per partner (same inline editing for missing values) */}
          <div className="md:hidden">
            <div className="flex items-center gap-2 border-t border-line px-3.5 py-2.5">
              <span className="label">{t("partners.sort")}</span>
              <Select<Field>
                size="sm"
                value={sort.key}
                onChange={(key) => setSort({ key, dir: key === "invoice_paid_at" ? "desc" : "asc" })}
                ariaLabel={t("partners.sort")}
                className="min-w-0 flex-1"
                options={COLS.map((c) => ({ value: c.key, label: t(c.label) }))}
              />
              <button type="button" className="icon-btn size-8 shrink-0"
                onClick={() => setSort((s) => ({ ...s, dir: s.dir === "asc" ? "desc" : "asc" }))}
                aria-label={t(sort.dir === "asc" ? "partners.sortAsc" : "partners.sortDesc")}
                title={t(sort.dir === "asc" ? "partners.sortAsc" : "partners.sortDesc")}>
                {sort.dir === "asc" ? <ArrowUp size={14} /> : <ArrowDown size={14} />}
              </button>
            </div>
            {isLoading && <div className="p-4"><Skeleton className="h-64" /></div>}
            <ul className="divide-y divide-[var(--line)] border-t border-line">
              {pageRows.map((p) => (
                <li key={p.id} className="cursor-pointer px-3.5 py-3 transition-colors hover:bg-surface-muted" onClick={open(p.id)}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 pt-1.5 text-sm font-medium">
                      {isFieldMissing(p, "name") ? <MissingCell partner={p} field="name" /> : nameLink(p)}
                    </div>
                    {openLink(p)}
                  </div>
                  <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-1.5 text-xs">
                    {COLS.filter((c) => c.key !== "name").map((c) => (
                      <div key={c.key} className="contents">
                        <dt className="pt-0.5 text-ink-3">{t(c.label)}</dt>
                        <dd className={cn("min-w-0 break-words text-ink-2", (c.key === "postal_code" || c.key === "invoice_paid_at") && "tabular")}>
                          {isFieldMissing(p, c.key) ? (
                            <MissingCell partner={p} field={c.key} />
                          ) : c.key === "invoice_paid_at" ? (
                            longDate(p.invoice_paid_at!)
                          ) : (
                            p[c.key]
                          )}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </li>
              ))}
            </ul>
            {!isLoading && rows.length === 0 && (
              <EmptyState title={t("partners.empty")} body={all.length ? undefined : t("partners.emptyBody")} />
            )}
          </div>

          <div className="scrollbar-thin hidden overflow-x-auto md:block">
            <table className="w-full min-w-[960px] text-sm">
              <thead>
                <tr className="border-y border-line text-left text-[11px] tracking-wide text-ink-3 uppercase">
                  {COLS.map((c) => {
                    const active = sort.key === c.key;
                    const Icon = !active ? ArrowUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
                    return (
                      <th key={c.key} className="px-5 py-2.5 font-medium" aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
                        <button type="button" onClick={() => toggleSort(c.key)} title={t("partners.sortBy", { col: t(c.label) })}
                          className={cn("inline-flex items-center gap-1 uppercase hover:text-ink", active && "text-ink")}>
                          {t(c.label)} <Icon size={11} className={active ? "text-brand-text" : "opacity-50"} />
                        </button>
                      </th>
                    );
                  })}
                  <th className="w-12 px-2 py-2.5"><span className="sr-only">{t("pd.openShort")}</span></th>
                </tr>
              </thead>
              <tbody>
                {isLoading && (
                  <tr><td colSpan={COLS.length + 1} className="p-5"><Skeleton className="h-64" /></td></tr>
                )}
                {pageRows.map((p) => (
                  <tr key={p.id} onClick={open(p.id)} className="cursor-pointer border-b border-line align-top transition-colors last:border-0 hover:bg-surface-muted">
                    {COLS.map((c) => (
                      <td key={c.key} className={cn("px-5 py-3", c.key === "name" ? "font-medium" : "text-ink-2",
                        (c.key === "postal_code" || c.key === "invoice_paid_at") && "tabular")}>
                        {isFieldMissing(p, c.key) ? (
                          <MissingCell partner={p} field={c.key} />
                        ) : c.key === "name" ? (
                          nameLink(p)
                        ) : c.key === "invoice_paid_at" ? (
                          longDate(p.invoice_paid_at!)
                        ) : (
                          p[c.key]
                        )}
                      </td>
                    ))}
                    <td className="px-2 py-2">{openLink(p)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!isLoading && rows.length === 0 && (
              <EmptyState title={t("partners.empty")} body={all.length ? undefined : t("partners.emptyBody")} />
            )}
          </div>
          </>
        )}
        {!isError && rows.length > 0 && (
          <Pagination page={page} size={size} total={rows.length} onPage={goToPage} onSize={setSize} sizes={SIZES} />
        )}
      </motion.section>
    </>
  );
}
