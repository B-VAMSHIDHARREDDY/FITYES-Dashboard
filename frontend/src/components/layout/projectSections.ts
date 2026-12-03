import { useEffect } from "react";

import type { MessageKey } from "@/i18n/en";
import { useI18n } from "@/i18n/I18nProvider";

import type { SubLink } from "./SubBar";

/** The pages grouped under "Projects" in the top nav; each one shows these as tabs in its SubBar. */
export const PROJECT_SECTIONS: { to: string; label: MessageKey }[] = [
  { to: "/listings", label: "nav.listings" },
  { to: "/deals", label: "nav.deals" },
  { to: "/communications", label: "nav.comms" },
  { to: "/market", label: "nav.market" },
];

export function isProjectSection(pathname: string): boolean {
  return PROJECT_SECTIONS.some(({ to }) => pathname === to || pathname.startsWith(`${to}/`));
}

// Fetch the other tabs' code up front (same chunks App.tsx lazy-loads), so switching tabs never
// falls back to the full-page skeleton, which would also blank out the shared header bar.
let preloaded = false;
function preloadSections() {
  if (preloaded) return;
  preloaded = true;
  void import("@/features/listings/ListingsPage");
  void import("@/features/deals/DealsBoardPage");
  void import("@/features/comms/CommunicationsPage");
  void import("@/features/market/MarketPage");
}

export function useProjectSectionLinks(): SubLink[] {
  const { t } = useI18n();
  useEffect(preloadSections, []);
  return PROJECT_SECTIONS.map(({ to, label }) => ({ to, label: t(label) }));
}
