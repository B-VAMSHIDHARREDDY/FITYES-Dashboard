import { useQuery } from "@tanstack/react-query";

import { api } from "@/api/client";

/** GET /partner-overview — mirrors app/schemas/partner_overview.py. */
export interface OverviewKpis {
  partners: number;
  active_partners: number;
  open_tasks: number;
  overdue_tasks: number;
  partners_overdue: number;
  due_this_week: number;
  waiting_on_partner: number;
  properties: number;
  properties_in_pipeline: number;
  signed_leases: number;
  upcoming_openings: number;
}

export interface OverviewPartnerRef {
  gid: string;
  partner_name: string;
  owner_name: string | null;
  open_tasks: number;
  overdue: number;
}

export interface OverviewPhase {
  /** a "Bereich" value; "__none__" = no phase could be derived */
  value: string;
  color: string | null;
  count: number;
  partners: OverviewPartnerRef[];
}

export interface FunnelStep {
  value: string;
  color: string | null;
  kind: "pipeline" | "signed" | "lost";
  count: number;
  open: number;
}

export interface UpcomingOpening {
  project_gid: string;
  task_gid: string;
  task_name: string;
  partner_name: string;
  owner_name: string | null;
  address: string;
  date: string;
}

export interface AttentionRow extends OverviewPartnerRef {
  phase: string | null;
  phase_color: string | null;
  oldest_due_on: string | null;
  waiting_on_partner: number;
}

export interface RecentComment {
  gid: string;
  project_gid: string;
  task_gid: string;
  task_name: string;
  partner_name: string;
  author_name: string | null;
  text: string;
  created_at: string;
}

export interface CompletedTask {
  project_gid: string;
  gid: string;
  name: string;
  partner_name: string;
  assignee_name: string | null;
  completed_at: string;
  area: string | null;
  area_color: string | null;
}

export interface RentLease {
  project_gid: string;
  gid: string;
  partner_name: string;
  address: string | null;
  rent_month: number;
  price_per_sqm: number | null;
  area_sqm: number | null;
}

/** Base rent in EUR: signed leases (the partners' studios) and spaces still being worked on. */
export interface RentSummary {
  signed_monthly: number;
  signed_yearly: number;
  signed_with_rent: number;
  signed_price_per_sqm: number | null;
  signed_area_sqm: number;
  signed_conversion_costs: number;
  signed_rent_free_months: number;
  pipeline_monthly: number;
  pipeline_with_rent: number;
  pipeline_price_per_sqm: number | null;
  negotiation_monthly: number;
  negotiation_count: number;
  leases: RentLease[];
}

export interface PartnerOverview {
  today: string;
  last_synced_at: string | null;
  kpis: OverviewKpis;
  /** missing when the API is older than the frontend */
  rent?: RentSummary;
  phases: OverviewPhase[];
  property_funnel: FunnelStep[];
  openings: UpcomingOpening[];
  attention: AttentionRow[];
  recent_comments: RecentComment[];
  recently_completed: CompletedTask[];
}

/** Key starts with "partner-board" so the overview refreshes after an Asana sync. */
export const usePartnerOverview = () =>
  useQuery({
    queryKey: ["partner-board", "overview"] as const,
    queryFn: ({ signal }) => api.get<PartnerOverview>("/partner-overview", undefined, signal),
    staleTime: 30_000,
  });
