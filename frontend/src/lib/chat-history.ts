/**
 * Chat History API Client
 * Conversation list + message loading for the sidebar history panel.
 */

import { apiClient } from "./api-client";
import type { QueryClient } from "@tanstack/react-query";
import type { ConversationSummary, ConversationExchange } from "./api-types";

/**
 * Optimistically prepend a temporary conversation entry for `sessionId`
 * to every cached ["chat", "conversations"] query. Skips if the session is
 * already tracked (prevents duplicates). The temp entry uses a negative id
 * and is replaced by the real server row on the next invalidation/refetch.
 */
export function optimisticAddConversation(
  queryClient: QueryClient,
  sessionId: string,
  title: string,
  cityName: string | null
): void {
  const now = new Date().toISOString();
  queryClient.setQueriesData<{ conversations: ConversationSummary[] }>(
    { queryKey: ["chat", "conversations"] },
    (old) => {
      if (!old) return old;
      if (old.conversations.some((c) => c.session_id === sessionId)) {
        return old;
      }
      const temp: ConversationSummary = {
        id: -Date.now(),
        session_id: sessionId,
        title: title.trim().slice(0, 80) || "Weather chat",
        city_name: cityName,
        message_count: 0,
        created_at: now,
        last_active_at: now,
      };
      return { conversations: [temp, ...old.conversations] };
    }
  );
}

/**
 * Guest session id is sent via the X-Session-Id header (not the URL query
 * string) so the credential stays out of access logs, proxies and browser
 * history. The backend still accepts the legacy ?session_id= param during
 * rollout, but new clients must not use it.
 */
function sessionHeaders(sessionId?: string): Record<string, string> | undefined {
  return sessionId ? { "X-Session-Id": sessionId } : undefined;
}

export const chatHistoryApi = {
  /**
   * List conversations for the current user (auth) or guest session.
   * sessionId is only sent for guests; the backend ignores it for auth users.
   */
  async listConversations(
    sessionId?: string,
    search?: string
  ): Promise<{ conversations: ConversationSummary[] }> {
    const params = new URLSearchParams();
    if (search && search.trim()) params.set("q", search.trim());
    const qs = params.toString();
    return apiClient.get<{ conversations: ConversationSummary[] }>(
      `/api/chat/conversations${qs ? `?${qs}` : ""}`,
      { headers: sessionHeaders(sessionId) }
    );
  },

  /**
   * Load exchanges for one conversation (ownership verified server-side).
   */
  async getMessages(
    conversationId: number,
    sessionId?: string
  ): Promise<{ messages: ConversationExchange[] }> {
    return apiClient.get<{ messages: ConversationExchange[] }>(
      `/api/chat/conversations/${conversationId}/messages`,
      { headers: sessionHeaders(sessionId) }
    );
  },

  /**
   * Permanently delete one conversation (ownership verified server-side).
   */
  async deleteConversation(
    conversationId: number,
    sessionId?: string
  ): Promise<{ deleted: boolean }> {
    return apiClient.delete<{ deleted: boolean }>(
      `/api/chat/conversations/${conversationId}`,
      { headers: sessionHeaders(sessionId) }
    );
  },

  /**
   * Permanently delete ALL conversations visible to the caller
   * (own user history, or this guest session's history only).
   */
  async clearConversations(sessionId?: string): Promise<{ deleted: number }> {
    return apiClient.delete<{ deleted: number }>(
      `/api/chat/conversations`,
      { headers: sessionHeaders(sessionId) }
    );
  },
};

/**
 * Shared React Query options for loading one conversation's messages.
 * Keyed by user scope + conversation + session so cached messages never
 * leak between users or guest sessions. staleTime keeps revisits instant.
 */
export function conversationMessagesQueryOptions(
  conversationId: number,
  sessionId: string | undefined,
  scope: string
) {
  return {
    queryKey: ["chat", "messages", scope, conversationId, sessionId ?? "none"],
    queryFn: () => chatHistoryApi.getMessages(conversationId, sessionId),
    staleTime: 5 * 60 * 1000,
  };
}
