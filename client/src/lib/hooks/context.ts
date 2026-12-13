/* hooks/context.ts — React Query hooks for Project Context: the repo's documents
   (GET /repos/:id/context, GET/PUT /repos/:id/context/file) and the document
   lists attached to an agent or a skill (GET/PUT /agents|skills/:id/context). */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  AgentContextAttachments,
  ContextAttachments,
  ContextDoc,
  ContextDocContent,
  ProjectContextList,
  SaveContextDocInput,
  SetContextAttachmentsInput,
} from "@devdigest/shared";
import { api } from "@/lib/api";

export const contextKeys = {
  all: ["context"] as const,
  list: (repoId: string | null | undefined) => ["context", "list", repoId] as const,
  listAll: ["context", "list"] as const,
  file: (repoId: string | null | undefined, path: string | null | undefined) =>
    ["context", "file", repoId, path] as const,
  agent: (agentId: string | null | undefined) => ["context", "agent", agentId] as const,
  skill: (skillId: string | null | undefined) => ["context", "skill", skillId] as const,
};

export function useProjectContext(repoId: string | null | undefined) {
  return useQuery({
    queryKey: contextKeys.list(repoId),
    queryFn: () => api.get<ProjectContextList>(`/repos/${repoId}/context`),
    enabled: !!repoId,
  });
}

export function useContextFile(repoId: string | null | undefined, path: string | null | undefined) {
  return useQuery({
    queryKey: contextKeys.file(repoId, path),
    queryFn: () =>
      api.get<ContextDocContent>(`/repos/${repoId}/context/file?path=${encodeURIComponent(path ?? "")}`),
    enabled: !!repoId && !!path,
  });
}

export function useSaveContextFile(repoId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SaveContextDocInput) => api.put<ContextDoc>(`/repos/${repoId}/context/file`, input),
    // The editor shows the error inline.
    meta: { toastErrors: false },
    onSuccess: (doc, input) => {
      qc.setQueryData<ContextDocContent>(contextKeys.file(repoId, doc.path), { ...doc, content: input.content });
      qc.invalidateQueries({ queryKey: contextKeys.list(repoId) });
    },
  });
}

export function useAgentContext(agentId: string | null | undefined) {
  return useQuery({
    queryKey: contextKeys.agent(agentId),
    queryFn: () => api.get<AgentContextAttachments>(`/agents/${agentId}/context`),
    enabled: !!agentId,
  });
}

export function useSetAgentContext(agentId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SetContextAttachmentsInput) =>
      api.put<AgentContextAttachments>(`/agents/${agentId}/context`, input),
    meta: { toastErrors: false },
    onSuccess: (data) => {
      qc.setQueryData(contextKeys.agent(agentId), data);
      // `used_by_agents` of every repo's list changes with the attachments.
      qc.invalidateQueries({ queryKey: contextKeys.listAll });
    },
  });
}

export function useSkillContext(skillId: string | null | undefined) {
  return useQuery({
    queryKey: contextKeys.skill(skillId),
    queryFn: () => api.get<ContextAttachments>(`/skills/${skillId}/context`),
    enabled: !!skillId,
  });
}

export function useSetSkillContext(skillId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SetContextAttachmentsInput) =>
      api.put<ContextAttachments>(`/skills/${skillId}/context`, input),
    meta: { toastErrors: false },
    onSuccess: (data) => {
      qc.setQueryData(contextKeys.skill(skillId), data);
      // A skill's list is inherited by its agents.
      qc.invalidateQueries({ queryKey: [...contextKeys.all, "agent"] });
    },
  });
}

/** Reindex: the server syncs the clone with GitHub, then answers the new list.
    A failure toasts once (the default) and the old list stays. */
export function useReindexContext(repoId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<ProjectContextList>(`/repos/${repoId}/context/reindex`),
    onSuccess: (list) => {
      qc.setQueryData(contextKeys.list(repoId), list);
      // The documents' text and the index state changed with the sync.
      qc.invalidateQueries({ queryKey: ["context", "file", repoId] });
      qc.invalidateQueries({ queryKey: ["repo-intel-state", repoId] });
    },
  });
}
