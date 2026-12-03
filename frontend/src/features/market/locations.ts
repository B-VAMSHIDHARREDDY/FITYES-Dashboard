/**
 * Locations page data: GET /partner-locations (rent and catchment by region, from the Asana mirror).
 * Metric definitions live in backend/app/services/partner_locations.py.
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { api } from "@/api/client";
import { useI18n } from "@/i18n/I18nProvider";

/** Filter value for "field not filled in" (matches the backend). */
export const NO_VALUE = "__none__";

export interface PartnerRef {
  gid: string;
  name: string;
}

export interface LocationStats {
  partners: number;
  properties: number;
  /** properties with a base rent per m² */
  with_rent: number;
  signed: number;
  lost: number;
  /** € base rent per m² per month */
  rent_sqm_avg: number | null;
  rent_sqm_median: number | null;
  rent_month_avg: number | null;
  area_avg: number | null;
  /** potential members within 7 / 10 / 15 minutes */
  pot7_avg: number | null;
  pot10_avg: number | null;
  pot15_avg: number | null;
  /** Σ monthly rent ÷ Σ 10-min potential: € per potential member per month */
  cost_per_member: number | null;
}

export interface LocationTotals extends LocationStats {
  pot10_median: number | null;
}

export interface LocationGroup extends LocationStats {
  /** federal state / cluster / city as written in Asana; null = not filled in */
  key: string | null;
  partner_list: PartnerRef[];
}

export interface FilterOption {
  value: string | null;
  partners: number;
}

export interface PropertyPoint {
  project_gid: string;
  gid: string;
  name: string;
  partner_name: string;
  city: string | null;
  state: string | null;
  cluster: string | null;
  status: string | null;
  status_color: string | null;
  signed: boolean;
  lost: boolean;
  area: number | null;
  rent_month: number | null;
  rent_sqm: number | null;
  pot7: number | null;
  pot10: number | null;
  pot15: number | null;
  cost_per_member: number | null;
}

export interface Locations {
  cluster: string | null;
  state: string | null;
  clusters: FilterOption[];
  /** states within the selected cluster */
  states: FilterOption[];
  totals: LocationTotals;
  by_state: LocationGroup[];
  by_cluster: LocationGroup[];
  by_city: LocationGroup[];
  points: PropertyPoint[];
}

export interface LocationsQuery {
  cluster?: string;
  state?: string;
}

export const useLocations = (q: LocationsQuery, enabled = true) =>
  useQuery({
    queryKey: ["partner-board", "locations", q] as const,
    queryFn: ({ signal }) => api.get<Locations>("/partner-locations", { ...q }, signal),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    enabled,
  });

/* ---------- one partner: GET /partner-locations/projects/{gid} ---------- */

/** One comparison group (the partner itself, its federal state / cluster, all partners); includes the partner. */
export interface Benchmark extends LocationStats {
  /** partner name / federal state / cluster; null for "all partners" */
  key: string | null;
  area_median: number | null;
  pot10_median: number | null;
  /** median of the per-property € per potential member */
  cost_per_member_median: number | null;
}

export interface ProjectLocationData {
  project: {
    gid: string;
    name: string;
    partner_name: string;
    home_town: string | null;
    state: string | null;
    cluster: string | null;
  };
  partner: Benchmark;
  /** null when the partner's Bundesland / Regional-Cluster is not filled in */
  state: Benchmark | null;
  cluster: Benchmark | null;
  overall: Benchmark;
  /** this partner's properties */
  points: PropertyPoint[];
  /** every other partner's properties (scatter background) */
  others: PropertyPoint[];
}

export const useProjectLocation = (gid: string) =>
  useQuery({
    queryKey: ["partner-board", "locations", "project", gid] as const,
    queryFn: ({ signal }) => api.get<ProjectLocationData>(`/partner-locations/projects/${encodeURIComponent(gid)}`, undefined, signal),
    staleTime: 60_000,
    enabled: !!gid,
  });

/** Number formats the shared helpers don't cover: € with cents (rent per m²) and compact counts. */
export function useLocFormat() {
  const { lang, t } = useI18n();
  return useMemo(() => {
    const locale = lang === "de" ? "de-DE" : "en-GB";
    const eur2 = new Intl.NumberFormat(locale, { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const compact = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 });
    return {
      eur2: (n: number) => eur2.format(n),
      perSqm: (n: number) => t("unit.perSqm", { v: eur2.format(n) }),
      compact: (n: number) => compact.format(n),
    };
  }, [lang, t]);
}

/** "—" for missing numbers (never shown as 0). */
export const orDash = (n: number | null | undefined, fmt: (n: number) => string) => (n == null ? "—" : fmt(n));
