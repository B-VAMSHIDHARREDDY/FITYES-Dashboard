import { useProjectSectionLinks } from "@/components/layout/projectSections";
import { SubBar } from "@/components/layout/SubBar";
import { Skeleton } from "@/components/ui";
import { useI18n } from "@/i18n/I18nProvider";
import { number } from "@/lib/format";

import type { CommsStats } from "./api";
import { CommsInbox, CommsSearch } from "./CommsInbox";
import { useInbox } from "./inbox";

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <div className="min-w-0 rounded-2xl border border-line bg-surface-solid px-3.5 py-2">
      <p className="tabular text-lg leading-tight font-medium">{number(value)}</p>
      <p className="truncate text-[11px] text-ink-3">{label}</p>
    </div>
  );
}

function StatRow({ stats }: { stats: CommsStats | undefined }) {
  const { t } = useI18n();
  if (!stats) return <div className="grid grid-cols-3 gap-2 sm:w-[420px]">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-[52px]" />)}</div>;
  return (
    <div className="grid grid-cols-3 gap-2 sm:w-[420px]">
      <Stat value={stats.threads} label={t("comms.stat.threads")} />
      <Stat value={stats.comments_7d} label={t("comms.stat.comments7d")} />
      <Stat value={stats.partners_7d} label={t("comms.stat.partners7d")} />
    </div>
  );
}

/** /communications: every partner's conversations. The inbox itself is shared with the project detail page. */
export default function CommunicationsPage() {
  const { t } = useI18n();
  const sections = useProjectSectionLinks();
  // same URL state and cached query as the inbox below: only used for the header
  const { list, phoneThread } = useInbox();
  const data = list.data;
  const noData = data && data.stats.projects === 0;

  return (
    <>
      <SubBar
        crumbs={[{ label: t("crumb.workspace"), to: "/" }, { label: t("nav.comms") }]}
        links={sections}
        right={<CommsSearch className="flex-1 sm:w-64 sm:flex-none" />}
      />

      {!phoneThread && (
        <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-medium tracking-tight sm:text-[2rem]">{t("comms.title")}</h1>
            <p className="mt-1 text-sm text-ink-3">{t("comms.subtitle")}</p>
          </div>
          {!noData && <StatRow stats={data?.stats} />}
        </div>
      )}

      <CommsInbox />
    </>
  );
}
