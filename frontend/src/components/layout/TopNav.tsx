import { motion } from "framer-motion";
import { Bell, ChevronDown, FlaskConical, LogOut, Moon, Search, Sun, Volume2, VolumeX } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";

import { Popover } from "@/components/ui/Popover";
import { usePartnerOverview } from "@/features/desk/api";
import type { MessageKey } from "@/i18n/en";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/cn";
import type { Lang } from "@/lib/format";
import { sound } from "@/lib/sound";
import { isProjectSection } from "./projectSections";
import { useAuth } from "@/providers/AuthProvider";
import { useSampleData } from "@/providers/useSampleData";
import { useTheme } from "@/providers/ThemeProvider";
import { useSoundPrefs } from "@/providers/useSound";

// Top-level tabs. "Projects" covers Projects, Deals, Communications and Locations; those are tabs on the page itself.
const NAV_TABS: { to: string; label: MessageKey }[] = [
  { to: "/", label: "nav.desk" },
  { to: "/listings", label: "nav.listingsGroup" },
  { to: "/partners", label: "nav.partners" },
];

function SampleSwitch({ row = false, className }: { row?: boolean; className?: string }) {
  const { t } = useI18n();
  const { on, set } = useSampleData();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={t("sample.label")}
      title={t(on ? "sample.hintOn" : "sample.hintOff")}
      onClick={() => set(!on)}
      className={cn(
        "flex h-9 shrink-0 items-center gap-2 rounded-full border pr-1.5 pl-2.5 text-xs font-medium transition-colors",
        on ? "border-brand-text/50 bg-brand-soft text-ink" : "border-line bg-surface-muted text-ink-2 hover:text-ink",
        row && "w-full",
        className,
      )}
    >
      <FlaskConical size={14} className={cn("shrink-0", on && "text-brand-text")} />
      <span className={cn(row ? "flex-1 text-left" : "hidden xl:inline")}>{t("sample.label")}</span>
      <span className={cn("relative h-5 w-9 rounded-full transition-colors", on ? "bg-brand" : "bg-[var(--track)]")}>
        <motion.span
          layout
          transition={{ type: "spring", bounce: 0.25, duration: 0.3 }}
          className={cn("absolute top-0.5 size-4 rounded-full shadow-sm", on ? "right-0.5 bg-brand-ink" : "left-0.5 bg-ink-3")}
        />
      </span>
    </button>
  );
}

export function LanguageSwitch({ layoutId = "lang-pill", className }: { layoutId?: string; className?: string }) {
  const { lang, setLang, t } = useI18n();
  return (
    <div role="radiogroup" aria-label={t("nav.language")} className={cn("flex h-9 items-center rounded-full border border-line bg-surface-muted p-0.5", className)}>
      {(["de", "en"] as Lang[]).map((l) => (
        <button
          key={l}
          role="radio"
          aria-checked={lang === l}
          onClick={() => setLang(l)}
          className={cn("relative h-full rounded-full px-2.5 text-[11px] font-semibold uppercase transition-colors", lang === l ? "text-brand-ink" : "text-ink-2 hover:text-ink")}
        >
          {lang === l && <motion.span layoutId={layoutId} className="absolute inset-0 rounded-full bg-brand" transition={{ type: "spring", bounce: 0.2, duration: 0.4 }} />}
          <span className="relative">{l}</span>
        </button>
      ))}
    </div>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}

function AccountMenu() {
  const { t } = useI18n();
  const { user, logout } = useAuth();
  const { effects } = useSoundPrefs();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  if (!user) return null;

  return (
    <>
      <button
        ref={anchor}
        type="button"
        className="flex items-center gap-1 text-ink-2 hover:text-ink"
        aria-label={t("nav.account")}
        aria-haspopup="menu"
        aria-expanded={open}
        title={user.name}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="relative grid size-8 place-items-center rounded-full bg-brand-soft text-xs font-semibold text-brand-text">
          {initials(user.name)}
          <span className="absolute right-0 bottom-0 size-2 rounded-full bg-good-fill ring-2 ring-[var(--surface-solid)]" />
        </span>
        <ChevronDown size={14} className="hidden xl:block" />
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} align="end" matchWidth={false} className="w-60">
        <div className="px-3 pt-2.5 pb-2">
          <p className="truncate text-sm font-medium">{user.name}</p>
          <p className="truncate text-xs text-ink-3">{user.email ?? user.user_id}</p>
        </div>
        {/* phones: the header has no room for these, so they live here (hidden from sm up, where the header shows them) */}
        <div className="grid gap-1.5 border-t border-line px-2 py-2 sm:hidden">
          <div className="flex items-center justify-between gap-2 pl-1">
            <span className="text-xs text-ink-3">{t("nav.language")}</span>
            <LanguageSwitch layoutId="lang-pill-menu" />
          </div>
          <SampleSwitch row />
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={effects}
            onClick={() => sound.setEffects(!effects)}
            data-no-sound
            className="flex h-9 items-center gap-2 rounded-full border border-line bg-surface-muted px-2.5 text-left text-xs font-medium text-ink-2 hover:text-ink"
          >
            {effects ? <Volume2 size={14} /> : <VolumeX size={14} />}
            {t(effects ? "nav.soundOff" : "nav.soundOn")}
          </button>
        </div>
        <div className="my-1 h-px bg-line" />
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setOpen(false);
            logout();
          }}
          className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm text-ink-2 hover:bg-surface-muted hover:text-ink"
        >
          <LogOut size={15} /> {t("nav.signOut")}
        </button>
      </Popover>
    </>
  );
}

export function TopNav() {
  const { theme, toggle } = useTheme();
  const { t } = useI18n();
  const { effects } = useSoundPrefs();
  // Bell: overdue partner tasks (same numbers as the Overview page, shares its cached query).
  const overdue = usePartnerOverview().data?.kpis.overdue_tasks ?? 0;
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [searchOpen, setSearchOpen] = useState(false);
  const [q, setQ] = useState("");
  const navRef = useRef<HTMLElement>(null);

  const isActive = (to: string) =>
    to === "/" ? pathname === "/" : to === "/listings" ? isProjectSection(pathname) : pathname.startsWith(to);

  // When the tab strip scrolls (narrow screens), keep the active tab in view. Scrolls the strip only, never the page.
  useEffect(() => {
    const nav = navRef.current;
    const active = nav?.querySelector<HTMLElement>("[data-active]");
    if (!nav || !active || nav.scrollWidth <= nav.clientWidth) return;
    nav.scrollTo({ left: active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2, behavior: "smooth" });
  }, [pathname]);

  const submitSearch = (e: FormEvent) => {
    e.preventDefault();
    navigate(`/listings?q=${encodeURIComponent(q.trim())}`);
    setSearchOpen(false);
  };

  return (
    <header className="card flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[1.4rem] px-3 py-2.5">
      <NavLink to="/" className="shrink-0 px-2 text-lg font-semibold tracking-tight" aria-label="FITYES">
        FITYES
      </NavLink>

      {/* below xl the tabs get their own full-width row (they no longer fit beside the controls) */}
      <nav
        ref={navRef}
        className="no-scrollbar relative order-last flex w-full min-w-0 items-center gap-0.5 overflow-x-auto rounded-full border border-line bg-surface-muted p-1 xl:order-none xl:w-auto"
      >
        {NAV_TABS.map((tab) => {
          const active = isActive(tab.to);
          return (
            <NavLink
              key={tab.to}
              to={tab.to}
              data-active={active || undefined}
              className={cn(
                "relative flex shrink-0 items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-medium whitespace-nowrap transition-colors sm:flex-1 sm:px-3.5 xl:flex-none",
                active ? "text-brand-ink" : "text-ink-2 hover:text-ink",
              )}
            >
              {active && (
                <motion.span layoutId="nav-pill" className="absolute inset-0 rounded-full bg-brand shadow-sm" transition={{ type: "spring", bounce: 0.2, duration: 0.5 }} />
              )}
              <span className="relative">{t(tab.label)}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="ml-auto flex items-center gap-2">
        <form onSubmit={submitSearch} className="hidden items-center md:flex">
          <motion.div
            animate={{ width: searchOpen ? 220 : 36 }}
            transition={{ type: "spring", bounce: 0.15, duration: 0.4 }}
            className="relative flex h-9 items-center overflow-hidden rounded-full border border-line bg-surface-muted"
          >
            <button type="button" aria-label={t("nav.search")} onClick={() => setSearchOpen((o) => !o)} className="grid size-9 shrink-0 place-items-center text-ink-2 hover:text-ink">
              <Search size={16} />
            </button>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onBlur={() => !q && setSearchOpen(false)}
              tabIndex={searchOpen ? 0 : -1}
              placeholder={t("nav.searchPlaceholder")}
              className="h-full w-full bg-transparent pr-3 text-sm outline-none placeholder:text-ink-3"
            />
          </motion.div>
        </form>

        <SampleSwitch className="hidden sm:flex" />

        <LanguageSwitch className="hidden sm:flex" />

        <button
          className="icon-btn hidden sm:inline-grid"
          onClick={() => sound.setEffects(!effects)}
          aria-label={t(effects ? "nav.soundOff" : "nav.soundOn")}
          aria-pressed={effects}
          title={t(effects ? "nav.soundOff" : "nav.soundOn")}
          data-no-sound
        >
          {effects ? <Volume2 size={16} /> : <VolumeX size={16} />}
        </button>

        <button className="icon-btn" onClick={toggle} aria-label={t("nav.theme")} title={t("nav.theme")}>
          <motion.span key={theme} initial={{ rotate: -90, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} transition={{ duration: 0.3 }}>
            {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
          </motion.span>
        </button>

        <button className="icon-btn relative" aria-label={t("nav.attention")} title={t("nav.attention")} onClick={() => navigate("/#attention")}>
          <Bell size={16} />
          {overdue > 0 && (
            <span className="tabular absolute -top-1 -right-1 grid min-w-4 place-items-center rounded-full bg-bad-soft px-1 text-[9px] font-bold text-bad-on">
              {overdue > 9 ? "9+" : overdue}
            </span>
          )}
        </button>

        <AccountMenu />
      </div>
    </header>
  );
}
