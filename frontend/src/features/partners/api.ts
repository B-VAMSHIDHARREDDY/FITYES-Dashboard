import { useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/api/client";
import type { Page, Partner } from "@/api/types";

/** A partner as the API returns it; `phone` is delivered too but not part of the shared Partner type. */
export type PartnerFull = Partner & { phone?: string | null };

export const partnerKey = (id: number) => ["partners", "detail", id] as const;

/** One partner (GET /clients/{id}). Shows the row from the cached list straight away while it loads. */
export function usePartner(id: number) {
  const qc = useQueryClient();
  return useQuery<PartnerFull>({
    queryKey: partnerKey(id),
    queryFn: ({ signal }) => api.get<PartnerFull>(`/clients/${id}`, undefined, signal),
    enabled: Number.isInteger(id) && id > 0,
    placeholderData: (): PartnerFull | undefined => qc.getQueryData<Page<Partner>>(["partners"])?.items.find((p) => p.id === id),
  });
}

/** Keeps the detail cache in step after an inline edit (useUpdatePartner only updates the list). */
export function useSetPartner() {
  const qc = useQueryClient();
  return (saved: PartnerFull) => qc.setQueryData(partnerKey(saved.id), saved);
}
