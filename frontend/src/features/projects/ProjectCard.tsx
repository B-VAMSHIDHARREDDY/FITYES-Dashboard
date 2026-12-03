import { motion } from "framer-motion";
import { AlertTriangle, CalendarDays, CheckCircle2, CircleDot, Euro, Home, MapPin, MessageSquare, UserRound } from "lucide-react";
import { Link } from "react-router-dom";

import { Avatar } from "@/components/ui";
import { AsanaPill, useAsanaText } from "@/features/deals/partners/asana";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/cn";
import { money, moneyCents, number, relativeTime, shortDate } from "@/lib/format";

import type { ProjectCard as ProjectCardData } from "./api";

export const projectPath = (gid: string) => `/listings/${encodeURIComponent(gid)}`;

/** The partner's phase as an Asana-coloured pill ("No phase yet" when none could be derived). */
export function PhasePill({ phase, color, className }: { phase: string | null; color: string | null; className?: string }) {
  const { t } = useI18n();
  const tx = useAsanaText();
  return phase ? (
    <AsanaPill color={color} title={`${t("proj.phase")}: ${tx(phase)}`} className={className}>{tx(phase)}</AsanaPill>
  ) : (
    <AsanaPill color={null} className={className}>{t("proj.noPhase")}</AsanaPill>
  );
}

/** Rent: the signed lease (the partner's studio), else the range of the candidate spaces. */
export function RentLine({ project: p }: { project: ProjectCardData }) {
  const { t } = useI18n();
  const sqm = p.rent_price_per_sqm != null ? ` · ${moneyCents(p.rent_price_per_sqm)}/m²` : "";
  let text: string;
  if (p.rent_month != null) text = t("proj.rent.signed", { v: money(p.rent_month) }) + sqm;
  else if (p.candidate_rent_min != null && p.candidate_rent_max != null)
    text = (p.candidate_rent_min === p.candidate_rent_max
      ? t("proj.rent.candidate", { v: money(p.candidate_rent_min) })
      : t("proj.rent.candidates", { min: money(p.candidate_rent_min), max: money(p.candidate_rent_max) })) + sqm;
  else text = t("proj.rent.none");
  return (
    <p className={cn("mt-2 flex min-w-0 items-center gap-1.5 px-0.5 text-xs", p.rent_month != null ? "font-medium text-ink" : "text-ink-3")}>
      <Euro size={12} className="shrink-0" aria-hidden />
      <span className="tabular truncate" title={text}>{text}</span>
    </p>
  );
}

/** One partner project on the Projects page; the whole card opens the project detail page. */
export function ProjectCard({ project: p, i }: { project: ProjectCardData; i: number }) {
  const { t } = useI18n();
  const tx = useAsanaText();
  // "Leipzig · Saxony": the partner's home town and federal state from the portfolio
  const place = [p.city, p.federal_state && tx(p.federal_state)].filter(Boolean).join(" · ");
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 12) * 0.025 }} className="min-w-0">
      <Link
        to={projectPath(p.gid)}
        className="card flex h-full min-w-0 flex-col p-4 text-sm transition-[border-color] hover:border-ink-3 focus-visible:border-ink focus-visible:outline-none"
      >
        <div className="flex min-w-0 items-start gap-3">
          <Avatar agent={{ name: p.partner_name, avatar_color: "" }} size={36} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-medium text-ink" title={p.partner_name}>{p.partner_name}</p>
            <p className="flex min-w-0 items-center gap-1 text-xs text-ink-3">
              <MapPin size={12} className="shrink-0" />
              <span className="truncate">{place || "—"}</span>
            </p>
          </div>
          <PhasePill phase={p.phase} color={p.phase_color} className="shrink-0" />
        </div>

        {/* property */}
        <div className="mt-3 flex min-w-0 flex-wrap items-center gap-1.5 rounded-xl border border-line px-2.5 py-2">
          <Home size={13} className="shrink-0 text-ink-3" aria-hidden />
          {p.properties ? (
            <>
              <span className="tabular shrink-0 text-xs text-ink-2">{p.properties === 1 ? t("proj.propertiesOne") : t("proj.properties", { n: number(p.properties) })}</span>
              {p.property_status && (
                <AsanaPill color={p.property_status_color} title={tx(p.property_status)} className="min-w-0">{tx(p.property_status)}</AsanaPill>
              )}
              {p.signed > 0 && (
                <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-good" title={t("proj.signed")}>
                  <CheckCircle2 size={12} /> <span className="hidden min-[380px]:inline">{t("proj.signed")}</span>
                </span>
              )}
            </>
          ) : (
            <span className="text-xs text-ink-3">{t("proj.noProperties")}</span>
          )}
        </div>

        <RentLine project={p} />

        {/* tasks + conversation */}
        <div className="mt-3 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-3">
          <span className="inline-flex items-center gap-1" title={t("proj.openHint")}>
            <CircleDot size={12} /> <span className="tabular text-ink-2">{t("proj.open", { n: number(p.open_tasks) })}</span>
          </span>
          {p.overdue > 0 && (
            <span className="inline-flex items-center gap-1 font-medium text-bad" title={t("proj.overdueHint")}>
              <AlertTriangle size={12} /> <span className="tabular">{t("proj.overdue", { n: number(p.overdue) })}</span>
            </span>
          )}
          <span className={cn("inline-flex items-center gap-1", p.comments > 0 && "text-ink-2")} title={t("proj.commentsHint", { n: p.comments })}>
            <MessageSquare size={12} /> <span className="tabular">{number(p.comments)}</span>
          </span>
          {p.opening_on && (
            <span className="inline-flex items-center gap-1">
              <CalendarDays size={12} /> {t("proj.opening", { date: shortDate(p.opening_on) })}
            </span>
          )}
        </div>

        <div className="flex-1" />
        <div className="mt-3 flex min-w-0 items-center gap-2 border-t border-line pt-2.5 text-[11px] text-ink-3">
          {p.owner_name && (
            <span className="inline-flex min-w-0 flex-1 items-center gap-1" title={`${t("proj.manager")}: ${p.owner_name}`}>
              <UserRound size={11} className="shrink-0" />
              <span className="truncate">{p.owner_name}</span>
            </span>
          )}
          {p.last_activity_at && <span className="ml-auto shrink-0">{t("proj.lastActivity", { time: relativeTime(p.last_activity_at) })}</span>}
        </div>
      </Link>
    </motion.div>
  );
}
