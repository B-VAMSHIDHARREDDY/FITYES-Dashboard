import { useCallback, useSyncExternalStore } from "react";
import { useSearchParams } from "react-router-dom";

import { useCommsThreads } from "./api";

/** Conversations per page of the thread list (server-side paging). */
export const PAGE_SIZE = 20;
export const WINDOWS = ["7", "30", "90", "all"] as const;
export type Window = (typeof WINDOWS)[number];

const DESKTOP = "(min-width: 1024px)";
export function useIsDesktop() {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(DESKTOP);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia(DESKTOP).matches,
  );
}

export const threadKey = (t: { project_gid: string; task_gid: string }) => `${t.project_gid}:${t.task_gid}`;
export const splitKey = (key: string | null): [string, string] | null => {
  const [p, g] = (key ?? "").split(":");
  return p && g ? [p, g] : null;
};

/** Sets / removes URL search params in place (empty value = remove); other params (e.g. `tab`) are kept. */
export function usePatchParams() {
  const [, setParams] = useSearchParams();
  return useCallback(
    (next: Record<string, string | null>) =>
      setParams((prev) => {
        const p = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(next)) {
          if (v) p.set(k, v);
          else p.delete(k);
        }
        return p;
      }, { replace: true }),
    [setParams],
  );
}

/**
 * The inbox state lives in the URL (`partner`, `days`, `q`, `page`, `thread`, `task`), so a view can be
 * bookmarked and shared, and the page header and the inbox can read it independently: both call this
 * hook and share one cached query. With `projectGid` the inbox is locked to that partner project.
 */
export function useInbox(projectGid?: string) {
  const isDesktop = useIsDesktop();
  const [params] = useSearchParams();
  const patch = usePatchParams();

  const project = projectGid ?? params.get("partner") ?? "";
  const windowParam = params.get("days") as Window | null;
  const days: Window = windowParam && WINDOWS.includes(windowParam) ? windowParam : "all";
  const q = (params.get("q") ?? "").trim();
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "", 10) || 1);
  let openThread = splitKey(params.get("thread"));
  if (projectGid && openThread && openThread[0] !== projectGid) openThread = null; // a thread of another project
  const openTask = splitKey(params.get("task"));

  const list = useCommsThreads({
    project: project || undefined,
    q: q || undefined,
    days: days === "all" ? undefined : Number(days),
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
  });

  return { isDesktop, patch, project, days, q, page, openThread, openTask, list, phoneThread: !isDesktop && !!openThread };
}
