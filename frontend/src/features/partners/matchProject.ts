import type { PartnerProject } from "@/api/types";

/**
 * Comparison key for person names: lowercase, trimmed, single spaces, and umlauts / ß / accents folded so
 * "Schröder", "Schroeder" and "Schroder" compare equal (ä/ae → a, ö/oe → o, ü/ue → u, ß → ss).
 * Punctuation other than "&" becomes a space, so "Müller-Lüdenscheidt" ≈ "Mueller Luedenscheidt".
 */
export function normaliseName(s: string): string {
  return s
    .toLowerCase()
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ae/g, "a")
    .replace(/oe/g, "o")
    .replace(/ue/g, "u")
    .replace(/[^a-z0-9&]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** "12.05.2026 - Lena Hartwig" → "Lena Hartwig" (the project name starts with the start date). */
const withoutDatePrefix = (name: string) => name.replace(/^\s*\d{1,2}\.\d{1,2}\.\d{2,4}\s*[-–]\s*/, "");

/**
 * The people a project is for: "Kevin & Dennis Albers" → ["kevin albers", "dennis albers"] — a first name
 * without a surname borrows the surname of the last person.
 */
function people(normalised: string): string[] {
  const parts = normalised.split(/\s*(?:&|\bund\b|\band\b)\s*/).map((p) => p.trim()).filter(Boolean);
  const surname = parts.at(-1)?.split(" ").at(-1);
  return parts.map((p) => (!p.includes(" ") && surname && parts.length > 1 ? `${p} ${surname}` : p));
}

/** True when `needle` occurs in `hay` as whole words. */
const containsWords = (hay: string, needle: string) => ` ${hay} `.includes(` ${needle} `);

/**
 * Asana projects that belong to a partner from the Excel list. A project matches when its partner name
 * (or its project name without the date prefix) equals the client's name after `normaliseName`, names one of
 * the people the project is for ("Kevin & Dennis Albers" covers "Kevin Albers"), or contains the client's full
 * name as whole words ("Christian Wurm & Michael Wurm" covers "Michael Wurm"). Exact matches come first.
 */
export function matchProjects(clientName: string, projects: readonly PartnerProject[]): PartnerProject[] {
  const key = normaliseName(clientName);
  if (!key || (!key.includes(" ") && key.length < 3)) return [];
  const scored: { p: PartnerProject; score: number }[] = [];
  for (const p of projects) {
    const names = [...new Set([p.partner_name, withoutDatePrefix(p.name)].filter(Boolean).map(normaliseName))];
    let score = 0;
    for (const n of names) {
      if (n === key) score = Math.max(score, 3);
      else if (people(n).includes(key)) score = Math.max(score, 2);
      else if (key.includes(" ") && containsWords(n, key)) score = Math.max(score, 1);
    }
    if (score) scored.push({ p, score });
  }
  return scored.sort((a, b) => b.score - a.score || a.p.name.localeCompare(b.p.name, "de")).map((s) => s.p);
}
