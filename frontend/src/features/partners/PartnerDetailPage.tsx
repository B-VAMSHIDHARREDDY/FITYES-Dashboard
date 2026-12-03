import { motion } from "framer-motion";
import {
  ArrowLeft,
  Building2,
  CalendarCheck,
  ExternalLink,
  Handshake,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  type LucideIcon,
} from "lucide-react";
import { type ReactNode, useMemo } from "react";
import { Link, useParams } from "react-router-dom";

import { ApiError } from "@/api/client";
import { usePartnerProjects } from "@/api/hooks";
import type { PartnerProject } from "@/api/types";
import { SubBar } from "@/components/layout/SubBar";
import { CardHeader, EmptyState, ErrorState, Pill, Skeleton, stagger } from "@/components/ui";
import type { MessageKey } from "@/i18n/en";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/cn";
import { initials, longDate } from "@/lib/format";
import { useSampleData } from "@/providers/useSampleData";

import { type PartnerFull, usePartner, useSetPartner } from "./api";
import { matchProjects } from "./matchProject";
import { COLS, type Field, isFieldMissing, missingFields, MissingCell } from "./partnerFields";

/** Tabs of the project detail page (/listings/:gid?tab=…). */
const VIEWS: { tab: string; label: MessageKey; Icon: LucideIcon }[] = [
  { tab: "properties", label: "pd.view.properties", Icon: Building2 },
  { tab: "deals", label: "pd.view.deals", Icon: Handshake },
  { tab: "comms", label: "pd.view.comms", Icon: MessageSquare },
  { tab: "location", label: "pd.view.location", Icon: MapPin },
];

function Info({ label, icon: Icon, children }: { label: string; icon: LucideIcon; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="label flex items-center gap-1.5">
        <Icon size={12} /> {label}
      </p>
      <div className="mt-1.5 min-w-0 text-sm break-words text-ink">{children}</div>
    </div>
  );
}

/* ---------- header card: name, contact, address, payment, completeness ---------- */
function PartnerCard({ partner }: { partner: PartnerFull }) {
  const { t } = useI18n();
  const setPartner = useSetPartner();
  const missing = missingFields(partner);
  const filled = COLS.length - missing.length;
  const value = (f: Field, show: (v: string) => ReactNode = (v) => v) =>
    isFieldMissing(partner, f) ? <MissingCell partner={partner} field={f} onSaved={setPartner} /> : show(partner[f]!);
  const phone = partner.phone?.trim();

  return (
    <motion.section {...stagger(0)} className="card mt-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-start gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-brand text-base font-semibold text-brand-ink sm:size-14 sm:text-lg">
          {isFieldMissing(partner, "name") ? "?" : initials(partner.name)}
        </span>
        <div className="min-w-0 flex-1">
          {isFieldMissing(partner, "name") ? (
            <>
              <h1 className="text-2xl font-medium tracking-tight text-ink-3 sm:text-[2rem]">{t("pd.unnamed")}</h1>
              <div className="mt-2">
                <MissingCell partner={partner} field="name" onSaved={setPartner} />
              </div>
            </>
          ) : (
            <h1 className="text-2xl font-medium tracking-tight break-words sm:text-[2rem]">{partner.name}</h1>
          )}
          <p className="mt-1 text-sm text-ink-3">
            {t("pd.idLabel", { id: partner.id })} · {t("pd.fromList")}
          </p>
        </div>
        {missing.length ? (
          <Pill tone="warn" dot>{t("pd.missingN", { n: missing.length })}</Pill>
        ) : (
          <Pill tone="good" dot>{t("pd.completeAll")}</Pill>
        )}
      </div>

      <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <Info label={t("partners.col.email")} icon={Mail}>
          {value("email", (v) => (
            <a href={`mailto:${v}`} className="break-all underline decoration-[var(--track)] underline-offset-2 hover:text-brand-text hover:decoration-current">
              {v}
            </a>
          ))}
        </Info>
        <Info label={t("pd.phone")} icon={Phone}>
          {phone ? (
            <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className="tabular underline decoration-[var(--track)] underline-offset-2 hover:text-brand-text hover:decoration-current">
              {phone}
            </a>
          ) : (
            <span className="text-ink-3">{t("pd.noPhone")}</span>
          )}
        </Info>
        <Info label={t("pd.address")} icon={MapPin}>
          <div className="grid gap-1.5">
            <div>{value("street")}</div>
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1.5">
              <span className="tabular">{value("postal_code")}</span>
              <span>{value("city")}</span>
            </div>
          </div>
        </Info>
        <Info label={t("pd.invoice")} icon={CalendarCheck}>
          <span className="tabular">{value("invoice_paid_at", (v) => longDate(v))}</span>
        </Info>
      </div>

      {/* completeness of the Excel record */}
      <div className="mt-6 border-t border-line pt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="label">{t("pd.completeness")}</p>
          <p className="tabular text-xs text-ink-3">{t("pd.fieldsOf", { n: filled, total: COLS.length })}</p>
        </div>
        <div className="mt-2 flex gap-1" aria-hidden>
          {COLS.map((c) => (
            <span key={c.key} className={cn("h-1.5 flex-1 rounded-full", isFieldMissing(partner, c.key) ? "bg-[var(--track)]" : "bg-brand")} />
          ))}
        </div>
        {missing.length ? (
          <p className="mt-2 text-xs text-ink-3">
            {t("pd.missingList", { fields: missing.map((c) => t(c.label)).join(", ") })} · {t("pd.fillHint")}
          </p>
        ) : (
          <p className="mt-2 text-xs text-ink-3">{t("pd.allFilled")}</p>
        )}
      </div>
    </motion.section>
  );
}

/* ---------- one matching Asana project ---------- */
function ProjectSummary({ project }: { project: PartnerProject }) {
  const { t } = useI18n();
  const f = project.fields ?? {};
  const manager = project.owner_name || f["Partner von"];
  const place = [f["Wohnort des Partners"], f["Bundesland"]].filter(Boolean).join(", ");
  const done = project.total_tasks - project.open_tasks;
  const pct = project.total_tasks ? Math.round((done / project.total_tasks) * 100) : 0;
  const base = `/listings/${encodeURIComponent(project.gid)}`;

  return (
    <div className="rounded-2xl border border-line p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <Link to={`${base}?tab=properties`} className="font-medium break-words hover:text-brand-text">
            {project.name}
          </Link>
          {project.partner_name && project.partner_name !== project.name && (
            <p className="mt-0.5 text-xs text-ink-3">{project.partner_name}</p>
          )}
        </div>
        <Pill tone={project.open_tasks ? "brand" : "good"}>{t("pd.tasksOpen", { open: project.open_tasks, total: project.total_tasks })}</Pill>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm lg:grid-cols-4">
        {[
          { label: t("pd.manager"), value: manager || t("common.unassigned") },
          { label: t("pd.location"), value: place || "—" },
          { label: t("pd.cluster"), value: f["Regional-Cluster"] || "—" },
          { label: t("pd.started"), value: project.started_on ? longDate(project.started_on) : "—" },
        ].map((row) => (
          <div key={row.label} className="min-w-0">
            <dt className="text-xs text-ink-3">{row.label}</dt>
            <dd className="mt-0.5 truncate text-ink" title={row.value}>{row.value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-4">
        <div className="flex items-baseline justify-between gap-2 text-xs">
          <span className="text-ink-3">{t("pd.tasks")}</span>
          <span className="tabular text-ink-2">{t("pd.tasksDone", { pct })}</span>
        </div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[var(--track)]">
          <motion.div className="h-full rounded-full bg-brand" initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.6 }} />
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        {VIEWS.map(({ tab, label, Icon }) => (
          <Link key={tab} to={`${base}?tab=${tab}`} className="btn btn-ghost justify-center">
            <Icon size={14} /> {t(label)}
          </Link>
        ))}
        {project.permalink_url && (
          <a href={project.permalink_url} target="_blank" rel="noreferrer noopener" className="btn btn-ghost col-span-2 justify-center sm:ml-auto">
            <ExternalLink size={14} /> {t("pd.openAsana")}
          </a>
        )}
      </div>
    </div>
  );
}

/* ---------- Asana project section ---------- */
function AsanaProjects({ partner }: { partner: PartnerFull }) {
  const { t } = useI18n();
  const { on: sample } = useSampleData();
  const projects = usePartnerProjects();
  const unnamed = isFieldMissing(partner, "name");
  const matches = useMemo(
    () => (unnamed || !projects.data ? [] : matchProjects(partner.name, projects.data)),
    [unnamed, partner.name, projects.data],
  );

  return (
    <motion.section {...stagger(1)} className="card mt-4 p-4 sm:p-6">
      <CardHeader title={t("pd.asana")} subtitle={t("pd.asanaSub")} />
      <div className="mt-4">
        {unnamed ? (
          <EmptyState title={t("pd.noName")} body={t("pd.noNameBody")} />
        ) : projects.isLoading ? (
          <Skeleton className="h-48" />
        ) : projects.isError ? (
          <ErrorState error={projects.error} onRetry={() => void projects.refetch()} />
        ) : matches.length === 0 ? (
          <EmptyState
            title={t("pd.noProject")}
            body={t("pd.noProjectBody", { name: partner.name })}
            action={sample ? <p className="mt-1 max-w-sm text-xs text-ink-3">{t("pd.noProjectSample")}</p> : undefined}
          />
        ) : (
          <div className="grid gap-3">
            {matches.length > 1 && <p className="text-xs text-ink-3">{t("pd.asanaSeveral", { n: matches.length })}</p>}
            {matches.map((p) => (
              <ProjectSummary key={p.gid} project={p} />
            ))}
          </div>
        )}
      </div>
    </motion.section>
  );
}

/** Partner detail (/partners/:clientId): the Excel record plus the partner's Asana project. */
export default function PartnerDetailPage() {
  const { t } = useI18n();
  const { clientId = "" } = useParams();
  const id = /^\d+$/.test(clientId) ? Number(clientId) : NaN;
  const { data: partner, isLoading, isError, error, refetch } = usePartner(id);
  const notFound = Number.isNaN(id) || (error instanceof ApiError && error.status === 404);
  const name = partner ? (isFieldMissing(partner, "name") ? t("pd.unnamed") : partner.name) : notFound ? t("pd.notFound") : "…";

  return (
    <>
      <SubBar crumbs={[{ label: t("crumb.workspace"), to: "/" }, { label: t("nav.partners"), to: "/partners" }, { label: name }]} />
      <div className="mt-6">
        <Link to="/partners" className="btn btn-ghost">
          <ArrowLeft size={14} /> {t("pd.back")}
        </Link>
      </div>

      {notFound ? (
        <section className="card mt-4">
          <EmptyState
            title={t("pd.notFound")}
            body={t("pd.notFoundBody", { id: clientId })}
            action={<Link to="/partners" className="btn btn-ghost mt-2"><ArrowLeft size={14} /> {t("pd.back")}</Link>}
          />
        </section>
      ) : partner ? (
        <>
          <PartnerCard partner={partner} />
          <AsanaProjects partner={partner} />
        </>
      ) : isError ? (
        <section className="card mt-4">
          <ErrorState error={error} onRetry={() => void refetch()} />
        </section>
      ) : isLoading ? (
        <div className="mt-4 grid gap-4">
          <Skeleton className="h-72" />
          <Skeleton className="h-56" />
        </div>
      ) : null}
    </>
  );
}
