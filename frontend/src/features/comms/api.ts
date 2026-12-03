import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { api } from "@/api/client";
import type { AsanaBadge } from "@/api/types";

/* ---------- types (backend: app/schemas/partner_comms.py) ---------- */
export type CommentRole = "partner" | "manager" | "other";

export interface CommsComment {
  gid: string;
  author_name: string | null;
  text: string;
  created_at: string;
  /** partner / partner manager (project owner) / someone else, matched by name */
  role: CommentRole;
}

export interface CommsThread {
  project_gid: string;
  task_gid: string;
  task_name: string;
  completed: boolean;
  partner_name: string;
  owner_name: string | null;
  badges: AsanaBadge[];
  comment_count: number;
  /** text is an excerpt */
  last_comment: CommsComment;
  /** authors, most recent first */
  participants: string[];
}

export interface CommsStats {
  threads: number;
  comments: number;
  comments_7d: number;
  partners_7d: number;
  /** partner projects in the mirror; 0 = nothing synced yet */
  projects: number;
}

export interface CommsPartner {
  gid: string;
  partner_name: string;
  owner_name: string | null;
  threads: number;
  comments: number;
  last_at: string | null;
}

export interface CommsThreadList {
  total: number;
  items: CommsThread[];
  stats: CommsStats;
  partners: CommsPartner[];
}

export interface CommsThreadDetail {
  project_gid: string;
  task_gid: string;
  task_name: string;
  completed: boolean;
  partner_name: string;
  owner_name: string | null;
  badges: AsanaBadge[];
  permalink_url: string | null;
  project_permalink_url: string | null;
  /** oldest first */
  comments: CommsComment[];
}

export interface CommsQuery {
  project?: string;
  q?: string;
  days?: number;
  limit?: number;
  offset?: number;
}

/* ---------- queries ---------- */
// Keys start with "partner-board" so a finished Asana sync (useAsanaSync) refreshes them too.
export const commsKeys = {
  threads: (q: CommsQuery) => ["partner-board", "comms", "threads", q] as const,
  task: (projectGid: string, gid: string) => ["partner-board", "comms", "task", projectGid, gid] as const,
};

export const useCommsThreads = (query: CommsQuery) =>
  useQuery({
    queryKey: commsKeys.threads(query),
    queryFn: ({ signal }) => api.get<CommsThreadList>("/partner-comms", { ...query }, signal),
    placeholderData: keepPreviousData,
  });

export const useTaskComments = (projectGid: string | null, gid: string | null) =>
  useQuery({
    queryKey: commsKeys.task(projectGid ?? "", gid ?? ""),
    queryFn: ({ signal }) => api.get<CommsThreadDetail>(`/partner-comms/tasks/${projectGid}/${gid}`, undefined, signal),
    enabled: !!projectGid && !!gid,
  });
