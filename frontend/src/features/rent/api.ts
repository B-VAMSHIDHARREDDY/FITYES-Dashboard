/**
 * Rent page data: GET /partner-rent (Asana mirror). Every figure is defined in
 * backend/app/services/partner_rent.py; amounts are EUR per month unless named otherwise.
 */
import { useQuery } from "@tanstack/react-query";

import { api } from "@/api/client";

export type RentIssue = "implausible" | "no_rent" | "no_area" | "no_service";
export type PipelineStage = "negotiation" | "viewing" | "search";

export interface RentRow {
  project_gid: string;
  gid: string;
  partner_name: string;
  address: string | null;
  city: string | null;
  status: string | null;
  status_color: string | null;
  stage: PipelineStage | "signed" | "lost";
  opening_on: string | null;
  area_sqm: number | null;
  /** base rent (Kaltmiete) */
  cold_month: number | null;
  cold_sqm: number | null;
  /** service charges (Nebenkosten) */
  service_month: number | null;
  service_sqm: number | null;
  /** cold + service; null while service charges are unknown */
  warm_month: number | null;
  warm_sqm: number | null;
  rent_free_months: number;
  /** cold rent waived in the rent-free months */
  rent_free_value: number | null;
  conversion_costs: number | null;
  /** conversion costs in months of rent */
  conversion_months: number | null;
  /** cash for the first 12 months: paying months of cold rent + 12 × service + conversion */
  year1_cost: number | null;
  potential_10: number | null;
  /** cold rent ÷ 10-min potential */
  cost_per_member: number | null;
  /** median €/m² of the other properties in the same city (≥3), else of all */
  market_sqm: number | null;
  market_basis: "city" | "all" | null;
  /** cold_sqm ÷ market_sqm − 1 */
  vs_market: number | null;
  issues: RentIssue[];
}

export interface LeadingCandidate extends RentRow {
  candidates: number;
}

export interface RentPortfolio {
  count: number;
  with_rent: number;
  with_service: number;
  cold_month: number;
  service_month: number;
  warm_month: number;
  warm_year: number;
  area_sqm: number;
  /** area-weighted: Σ rent ÷ Σ area */
  cold_sqm: number | null;
  warm_sqm: number | null;
  conversion_costs: number;
  rent_free_value: number;
  year1_cost: number;
  cost_per_member: number | null;
  vs_market_median: number | null;
}

export interface RentPipeline extends RentPortfolio {
  partners: number;
  partners_without_rent: number;
  candidates: number;
  candidate_rent_min: number | null;
  candidate_rent_max: number | null;
  by_stage: { stage: PipelineStage; partners: number; cold_month: number; warm_month: number }[];
}

export interface RentData {
  signed: RentPortfolio;
  pipeline: RentPipeline;
  /** signed warm rent + expected pipeline warm rent */
  combined_warm_month: number;
  market: { properties: number; cold_sqm_p25: number | null; cold_sqm_median: number | null; cold_sqm_p75: number | null };
  coverage: { properties: number; with_rent: number; with_area: number; with_service: number; implausible: number };
  leases: RentRow[];
  leading: LeadingCandidate[];
}

export const useRent = () =>
  useQuery({
    queryKey: ["partner-board", "rent"] as const,
    queryFn: ({ signal }) => api.get<RentData>("/partner-rent", undefined, signal),
    staleTime: 60_000,
  });
