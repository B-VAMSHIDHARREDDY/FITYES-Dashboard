/** Deals board (embedded mode) extra strings. Keys are merged into en.ts / de.ts; `de` must have every key of `en`. */
export const en = {
  "deals2.search": "Search this project's tasks…",
  "deals2.showMore": "Show more ({n} left)",
  "deals2.loadingMore": "Loading…",
  "deals2.capped": "+{n} more — search to narrow down",
} as const;

export const de: Record<keyof typeof en, string> = {
  "deals2.search": "Aufgaben dieses Projekts suchen…",
  "deals2.showMore": "Mehr anzeigen (noch {n})",
  "deals2.loadingMore": "Wird geladen…",
  "deals2.capped": "+{n} weitere – Suche nutzen, um einzugrenzen",
};
