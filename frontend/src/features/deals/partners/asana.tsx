import { type ReactNode, useCallback } from "react";

import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/cn";

import { tr } from "./glossary";

/** Asana's enum colour names → their swatch colours, so groups and pills read like the Asana board. */
const ASANA_COLORS: Record<string, string> = {
  red: "#f06a6a",
  orange: "#ec8d71",
  "yellow-orange": "#f1bd6c",
  yellow: "#f8df72",
  "yellow-green": "#aecf55",
  green: "#5da283",
  "blue-green": "#4ecbc4",
  aqua: "#9ee7e3",
  blue: "#4573d2",
  indigo: "#8d84e8",
  purple: "#b36bd4",
  magenta: "#f9aaef",
  "hot-pink": "#f26fb2",
  pink: "#fc979a",
  "cool-gray": "#6d6e6f",
};

export const asanaColor = (name: string | null | undefined) => (name ? ASANA_COLORS[name] : undefined);

/** Colour dot: the full Asana colour on a neutral ring, readable on light and dark surfaces. */
export function AsanaDot({ color, className }: { color: string | null | undefined; className?: string }) {
  const hex = asanaColor(color);
  return (
    <span
      aria-hidden
      className={cn("inline-block size-2 shrink-0 rounded-full", !hex && "border border-ink-3", className)}
      style={hex ? { backgroundColor: hex } : undefined}
    />
  );
}

/** Asana-style value pill: tinted with the option colour, text stays in the theme's ink colour. */
export function AsanaPill({ color, children, title, className }: { color: string | null | undefined; children: ReactNode; title?: string; className?: string }) {
  const hex = asanaColor(color);
  return (
    <span
      title={title}
      className={cn(
        "inline-flex max-w-full min-w-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] leading-tight font-medium text-ink",
        !hex && "bg-surface-muted",
        className,
      )}
      style={hex ? { backgroundColor: `color-mix(in srgb, ${hex} 30%, transparent)` } : undefined}
    >
      <AsanaDot color={color} className="size-1.5" />
      <span className="truncate">{children}</span>
    </span>
  );
}

const URL_RE = /(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g;

/** Plain text with clickable links (task descriptions, text fields). */
export function Linkified({ text }: { text: string }) {
  const parts = text.split(URL_RE);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <a key={i} href={p} target="_blank" rel="noreferrer noopener" className="break-all text-ink underline decoration-ink-3 underline-offset-2 hover:decoration-ink">
            {p}
          </a>
        ) : (
          p
        ),
      )}
    </>
  );
}

/** Asana date values come as "2026-09-28" or "2026-09-28T00:00:00.000Z"; returns the day part or null. */
export const asanaDay = (value: string) => (/^\d{4}-\d{2}-\d{2}(T|$)/.test(value) ? value.slice(0, 10) : null);

export const isOverdue = (due: string | null, completed: boolean) => {
  if (!due || completed) return false;
  const today = new Date();
  const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  return due < iso;
};

/** Translates Asana's German wording when the UI is in English (see glossary.ts). */
export function useAsanaText(): (text: string) => string {
  const { lang } = useI18n();
  return useCallback((text: string) => (lang === "en" ? tr(text) : text), [lang]);
}
