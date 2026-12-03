import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { api, ApiError } from "@/api/client";

/** GET /partner-projects and /partner-projects/{gid} — mirrors app/schemas/partner_projects.py. */

export type ProjectSort = "recent" | "name" | "start" | "overdue";
export const PROJECT_SORTS: ProjectSort[] = ["recent", "name", "start", "overdue"];
export const NO_PHASE = "__none__";

export interface ProjectCard {
  gid: string;
  /** "dd.mm.yyyy - Partner Name" */
  name: string;
  partner_name: string;
  started_on: string | null;
  /** partner manager */
  owner_name: string | null;
  permalink_url: string | null;
  city: string | null;
  federal_state: string | null;
  cluster: string | null;
  /** a "Bereich" value (Asana, German); null = no phase */
  phase: string | null;
  phase_color: string | null;
  open_tasks: number;
  overdue: number;
  waiting_on_partner: number;
  done_tasks: number;
  properties: number;
  /** furthest "Status - Immobilie" of the properties that are not lost */
  property_status: string | null;
  property_status_color: string | null;
  property_stage: "search" | "viewing" | "negotiation" | "signed" | "lost" | null;
  signed: number;
  /** Rent in EUR. Signed lease = the partner's studio; candidates = spaces still being looked at. */
  rent_month: number | null;
  rent_year: number | null;
  rent_price_per_sqm: number | null;
  rent_free_months: number | null;
  conversion_costs: number | null;
  candidate_rent_min: number | null;
  candidate_rent_max: number | null;
  comments: number;
  opening_on: string | null;
  last_activity_at: string | null;
  position: number;
}

export interface ProjectPhaseCount {
  value: string;
  color: string | null;
  count: number;
}

export interface ProjectsPage {
  total: number;
  page: number;
  page_size: number;
  items: ProjectCard[];
  phases: ProjectPhaseCount[];
  last_synced_at: string | null;
}

export interface ProjectDetail extends ProjectCard {
  /** every portfolio column {Asana field name: display value} */
  fields: Record<string, string>;
  kpis: {
    open_tasks: number;
    overdue: number;
    waiting_on_partner: number;
    properties: number;
    signed: number;
    comments: number;
  };
  last_synced_at: string | null;
}

export interface ProjectsQuery {
  q?: string;
  phase?: string;
  sort?: ProjectSort;
  page: number;
  page_size: number;
}

export const usePartnerProjects = (query: ProjectsQuery) =>
  useQuery({
    // "partner-board" prefix: refreshed together with the board after an Asana sync
    queryKey: ["partner-board", "projects-list", query] as const,
    queryFn: ({ signal }) => api.get<ProjectsPage>("/partner-projects", { ...query }, signal),
    placeholderData: keepPreviousData,
  });

export const usePartnerProject = (gid: string) =>
  useQuery({
    queryKey: ["partner-board", "project-detail", gid] as const,
    queryFn: ({ signal }) => api.get<ProjectDetail>(`/partner-projects/${encodeURIComponent(gid)}`, undefined, signal),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
  });
