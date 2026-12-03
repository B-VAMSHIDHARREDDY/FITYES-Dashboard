import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { api } from "@/api/client";

/** GET /partner-properties: properties FITYES is renting for partners (Asana property tasks). */

export type PropertyStage = "search" | "viewing" | "negotiation" | "signed" | "lost";
export type PropertySort = "recent" | "rent" | "area" | "price_per_sqm" | "potential" | "status";
export type PropertyState = "active" | "lost" | "all";

export const PROPERTY_SORTS: PropertySort[] = ["recent", "status", "rent", "area", "price_per_sqm", "potential"];
export const NO_STATUS = "__none__";

export interface PartnerPropertyItem {
  project_gid: string;
  gid: string;
  name: string;
  partner_name: string;
  partner_manager: string | null;
  address: string;
  street: string | null;
  postal_code: string | null;
  city: string | null;
  status: string | null;
  status_color: string | null;
  stage: PropertyStage;
  area_sqm: number | null;
  rent_month: number | null;
  price_per_sqm: number | null;
  service_charges_per_sqm: number | null;
  conversion_costs: number | null;
  rent_free_months: number | null;
  potential_7: number | null;
  potential_10: number | null;
  potential_15: number | null;
  opening_on: string | null;
  listing_url: string | null;
  attachments: number;
  comments: number;
  due_on: string | null;
  assignee_name: string | null;
  completed: boolean;
  modified_at: string | null;
  permalink_url: string | null;
}

export interface PartnerPropertyStatus {
  value: string;
  color: string | null;
  stage: PropertyStage;
  count: number;
}

export interface PartnerPropertyTotals {
  properties: number;
  pipeline: number;
  viewing: number;
  negotiation: number;
  signed: number;
  lost: number;
  avg_price_per_sqm: number | null;
  signed_monthly_rent: number;
  signed_area_sqm: number;
}

export interface PartnerProperties {
  total: number;
  items: PartnerPropertyItem[];
  statuses: PartnerPropertyStatus[];
  partners: { gid: string; partner_name: string; count: number }[];
  totals: PartnerPropertyTotals;
}

export interface PartnerPropertiesQuery {
  project?: string;
  status?: string;
  q?: string;
  state?: PropertyState;
  sort?: PropertySort;
}

export const usePartnerProperties = (query: PartnerPropertiesQuery) =>
  useQuery({
    // "partner-board" prefix: refreshed together with the board after an Asana sync
    queryKey: ["partner-board", "properties", query] as const,
    queryFn: ({ signal }) => api.get<PartnerProperties>("/partner-properties", { ...query }, signal),
    placeholderData: keepPreviousData,
  });
