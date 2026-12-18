import { AgentApiError, parseErrorResponse } from "./errors";
import {
  getDefaultFetch,
  type AbortSignalLike,
  type FetchLike,
} from "./platform";
import { parseSSEStream } from "./sse";
import type {
  ChatRequest,
  Conversation,
  ConversationsPage,
  CreateConversationRequest,
  HealthResponse,
  MessagesPage,
  ProfilesResponse,
  SSEEvent,
  StopRunResponse,
  UpdateConversationRequest,
} from "./types";

export interface AgentClientConfig {
  baseUrl: string;
  fetchImpl?: FetchLike;
  getHeaders?: () => Promise<Record<string, string>> | Record<string, string>;
}

export interface StreamChatOptions {
  signal?: AbortSignalLike;
  onEvent: (event: SSEEvent) => void;
  onParseError?: (error: Error, rawData?: string) => void;
  onDone?: () => void;
}

export interface AgentClient {
  healthz(): Promise<HealthResponse>;
  getProfiles(): Promise<ProfilesResponse>;
  listConversations(cursor?: string, limit?: number): Promise<ConversationsPage>;
  createConversation(req?: CreateConversationRequest): Promise<Conversation>;
  getConversation(id: string): Promise<Conversation>;
  updateConversation(
    id: string,
    patch: UpdateConversationRequest,
  ): Promise<Conversation>;
  deleteConversation(id: string): Promise<void>;
  listMessages(
    conversationId: string,
    before?: string,
    limit?: number,
  ): Promise<MessagesPage>;
  stopRun(conversationId: string, runId?: string): Promise<StopRunResponse>;
  streamChat(req: ChatRequest, options: StreamChatOptions): Promise<void>;
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "");
}

function buildQuery(
  params: Record<string, string | number | undefined>,
): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      parts.push(
        `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`,
      );
    }
  }
  return parts.length > 0 ? `?${parts.join("&")}` : "";
}

export function createAgentClient(config: AgentClientConfig): AgentClient {
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  const fetchFn = config.fetchImpl ?? getDefaultFetch();

  async function resolveHeaders(
    extra?: Record<string, string>,
  ): Promise<Record<string, string>> {
    const baseHeaders = config.getHeaders ? await config.getHeaders() : {};
    return {
      ...baseHeaders,
      ...extra,
    };
  }

  async function requestJson<T>(
    method: string,
    path: string,
    options?: {
      body?: unknown;
      headers?: Record<string, string>;
      signal?: AbortSignalLike;
    },
  ): Promise<T> {
    const hasBody = options?.body !== undefined;
    const headers = await resolveHeaders({
      Accept: "application/json",
      ...(hasBody ? { "Content-Type": "application/json" } : {}),
      ...options?.headers,
    });

    const res = await fetchFn(`${baseUrl}${path}`, {
      method,
      headers,
      body: hasBody ? JSON.stringify(options?.body) : undefined,
      signal: options?.signal,
    });

    if (!res.ok) {
      throw await parseErrorResponse(res);
    }

    if (res.status === 204) {
      return undefined as T;
    }

    return (await res.json()) as T;
  }

  return {
    healthz() {
      return requestJson<HealthResponse>("GET", "/api/v1/healthz");
    },

    getProfiles() {
      return requestJson<ProfilesResponse>("GET", "/api/v1/profiles");
    },

    listConversations(cursor?: string, limit?: number) {
      const qs = buildQuery({ cursor, limit });
      return requestJson<ConversationsPage>(
        "GET",
        `/api/v1/conversations${qs}`,
      );
    },

    createConversation(req?: CreateConversationRequest) {
      return requestJson<Conversation>("POST", "/api/v1/conversations", {
        body: req ?? {},
      });
    },

    getConversation(id: string) {
      return requestJson<Conversation>(
        "GET",
        `/api/v1/conversations/${encodeURIComponent(id)}`,
      );
    },

    updateConversation(id: string, patch: UpdateConversationRequest) {
      return requestJson<Conversation>(
        "PATCH",
        `/api/v1/conversations/${encodeURIComponent(id)}`,
        { body: patch },
      );
    },

    async deleteConversation(id: string) {
      await requestJson<void>(
        "DELETE",
        `/api/v1/conversations/${encodeURIComponent(id)}`,
      );
    },

    listMessages(conversationId: string, before?: string, limit?: number) {
      const qs = buildQuery({ before, limit });
      return requestJson<MessagesPage>(
        "GET",
        `/api/v1/conversations/${encodeURIComponent(conversationId)}/messages${qs}`,
      );
    },

    stopRun(conversationId: string, runId?: string) {
      return requestJson<StopRunResponse>(
        "POST",
        `/api/v1/conversations/${encodeURIComponent(conversationId)}/stop`,
        { body: runId ? { run_id: runId } : {} },
      );
    },

    async streamChat(req: ChatRequest, options: StreamChatOptions) {
      const extraHeaders: Record<string, string> = {
        Accept: "text/event-stream",
        "Content-Type": "application/json",
      };
      if (req.client_message_id) {
        extraHeaders["Idempotency-Key"] = req.client_message_id;
      }

      const headers = await resolveHeaders(extraHeaders);
      const res = await fetchFn(`${baseUrl}/api/v1/chat`, {
        method: "POST",
        headers,
        body: JSON.stringify(req),
        signal: options.signal,
      });

      if (!res.ok) {
        throw await parseErrorResponse(res);
      }

      if (!res.body) {
        throw new AgentApiError({
          status: res.status,
          code: "empty_stream",
          message: "SSE response body is empty",
          requestId: res.headers.get("x-request-id") ?? undefined,
        });
      }

      await parseSSEStream(res.body, {
        onEvent: options.onEvent,
        onError: options.onParseError,
        onDone: options.onDone,
      });
    },
  };
}
