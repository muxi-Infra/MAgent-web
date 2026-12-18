import { createStore, type StoreApi } from "zustand/vanilla";
import type { AgentClient } from "../api";
import { AgentApiError, isAbortError } from "../errors";
import {
  createAbortController,
  generateId,
  type AbortControllerLike,
} from "../platform";
import type {
  Conversation,
  Message,
  Part,
  Profile,
  SSEEvent,
  ToolPart,
} from "../types";

export const DRAFT_CONVERSATION_KEY = "__draft__";

const EMPTY_MESSAGES: Message[] = [];

export interface AgentState {
  profiles: Profile[];
  selectedProfile: string;
  loadingProfiles: boolean;

  conversations: Conversation[];
  conversationsCursor: string;
  hasMoreConversations: boolean;
  loadingConversations: boolean;

  /** null represents a new draft conversation not yet persisted on the server */
  activeConversationId: string | null;

  /** Messages indexed by conversation ID (or DRAFT_CONVERSATION_KEY before run.started) */
  messagesByConv: Record<string, Message[]>;
  loadingMessages: boolean;

  /** Active streaming run state */
  isStreaming: boolean;
  activeRunId: string | null;
  abortController: AbortControllerLike | null;
  lastError: string | null;
}

export interface AgentActions {
  loadProfiles(): Promise<void>;
  setSelectedProfile(name: string): void;
  loadConversations(options?: {
    append?: boolean;
    limit?: number;
  }): Promise<void>;
  startNewConversation(): void;
  selectConversation(id: string): Promise<void>;
  renameConversation(id: string, title: string): Promise<Conversation>;
  togglePinConversation(id: string): Promise<Conversation>;
  deleteConversation(id: string): Promise<void>;
  sendMessage(text: string): Promise<void>;
  stopGeneration(): Promise<void>;
  clearError(): void;
}

export type AgentStore = AgentState & AgentActions;

export type AgentVanillaStore = StoreApi<AgentStore>;

function sortConversations(items: Conversation[]): Conversation[] {
  return [...items].sort((a, b) => {
    if (a.pinned !== b.pinned) {
      return a.pinned ? -1 : 1;
    }
    return b.updated_at.localeCompare(a.updated_at);
  });
}

function upsertConversation(
  list: Conversation[],
  item: Conversation,
): Conversation[] {
  const index = list.findIndex((c) => c.id === item.id);
  if (index === -1) {
    return sortConversations([item, ...list]);
  }
  const next = list.slice();
  next[index] = item;
  return sortConversations(next);
}

function updateMessageById(
  messagesByConv: Record<string, Message[]>,
  convKey: string,
  messageId: string,
  updater: (msg: Message) => Message,
): Record<string, Message[]> {
  const list = messagesByConv[convKey];
  if (!list || list.length === 0) {
    return messagesByConv;
  }
  const index = list.findIndex((m) => m.id === messageId);
  if (index === -1) {
    return messagesByConv;
  }
  const nextList = list.slice();
  nextList[index] = updater(list[index]);
  return {
    ...messagesByConv,
    [convKey]: nextList,
  };
}

function ensureTextOrReasoningPart(
  parts: Part[],
  partId: string,
  type: "text" | "reasoning",
  delta?: string,
): Part[] {
  const idx = parts.findIndex((p) => p.id === partId);
  if (idx === -1) {
    return [...parts, { id: partId, type, text: delta ?? "" }];
  }
  const existing = parts[idx];
  if (existing.type !== type) {
    return parts;
  }
  if (!delta) {
    return parts;
  }
  const next = parts.slice();
  next[idx] = {
    ...existing,
    text: existing.text + delta,
  };
  return next;
}

function upsertToolPart(
  parts: Part[],
  partId: string,
  createPart: () => ToolPart,
  updatePart: (existing: ToolPart) => ToolPart,
): Part[] {
  const idx = parts.findIndex((p) => p.id === partId);
  if (idx === -1) {
    return [...parts, createPart()];
  }
  const existing = parts[idx];
  if (existing.type !== "tool") {
    return parts;
  }
  const next = parts.slice();
  next[idx] = updatePart(existing);
  return next;
}

function formatErrorMessage(err: unknown): string {
  if (err instanceof AgentApiError) {
    return err.message;
  }
  if (err instanceof Error) {
    return err.message;
  }
  return String(err);
}

export function selectActiveMessages(state: AgentState): Message[] {
  const key = state.activeConversationId ?? DRAFT_CONVERSATION_KEY;
  return state.messagesByConv[key] ?? EMPTY_MESSAGES;
}

export function createAgentVanillaStore(
  client: AgentClient,
): AgentVanillaStore {
  return createStore<AgentStore>((set, get) => ({
    profiles: [],
    selectedProfile: "assistant",
    loadingProfiles: false,

    conversations: [],
    conversationsCursor: "",
    hasMoreConversations: false,
    loadingConversations: false,

    activeConversationId: null,
    messagesByConv: {},
    loadingMessages: false,

    isStreaming: false,
    activeRunId: null,
    abortController: null,
    lastError: null,

    async loadProfiles() {
      set({ loadingProfiles: true });
      try {
        const res = await client.getProfiles();
        const items = res.items ?? [];
        const current = get().selectedProfile;
        const hasCurrent = items.some((p) => p.name === current);
        set({
          profiles: items,
          selectedProfile: hasCurrent
            ? current
            : (items[0]?.name ?? current ?? "assistant"),
          loadingProfiles: false,
        });
      } catch (err) {
        set({
          loadingProfiles: false,
          lastError: formatErrorMessage(err),
        });
      }
    },

    setSelectedProfile(name: string) {
      set({ selectedProfile: name });
    },

    async loadConversations(options) {
      const append = options?.append ?? false;
      const limit = options?.limit ?? 20;
      const state = get();
      if (state.loadingConversations) {
        return;
      }
      const cursor = append ? state.conversationsCursor : undefined;
      if (append && !state.hasMoreConversations) {
        return;
      }

      set({ loadingConversations: true });
      try {
        const page = await client.listConversations(cursor, limit);
        set((prev) => {
          const merged = append
            ? [
                ...prev.conversations,
                ...page.items.filter(
                  (item) => !prev.conversations.some((c) => c.id === item.id),
                ),
              ]
            : page.items;
          return {
            conversations: sortConversations(merged),
            conversationsCursor: page.next_cursor ?? "",
            hasMoreConversations: Boolean(page.has_more),
            loadingConversations: false,
          };
        });
      } catch (err) {
        set({
          loadingConversations: false,
          lastError: formatErrorMessage(err),
        });
      }
    },

    startNewConversation() {
      set((prev) => {
        const nextMessages = { ...prev.messagesByConv };
        if (!prev.isStreaming) {
          delete nextMessages[DRAFT_CONVERSATION_KEY];
        }
        return {
          activeConversationId: null,
          messagesByConv: nextMessages,
          lastError: null,
        };
      });
    },

    async selectConversation(id: string) {
      set({
        activeConversationId: id,
        loadingMessages: true,
        lastError: null,
      });

      try {
        const page = await client.listMessages(id);
        const combined: Message[] = [...(page.items ?? [])];
        if (
          page.is_streaming &&
          page.streaming_message &&
          !combined.some((m) => m.id === page.streaming_message?.id)
        ) {
          combined.push(page.streaming_message);
        }

        set((prev) => ({
          messagesByConv: {
            ...prev.messagesByConv,
            [id]: combined,
          },
          conversations: prev.conversations.map((c) =>
            c.id === id ? { ...c, is_streaming: page.is_streaming } : c,
          ),
          loadingMessages: false,
        }));
      } catch (err) {
        set({
          loadingMessages: false,
          lastError: formatErrorMessage(err),
        });
      }
    },

    async renameConversation(id: string, title: string) {
      const updated = await client.updateConversation(id, { title });
      set((prev) => ({
        conversations: upsertConversation(prev.conversations, updated),
      }));
      return updated;
    },

    async togglePinConversation(id: string) {
      const existing = get().conversations.find((c) => c.id === id);
      const nextPinned = existing ? !existing.pinned : true;
      const updated = await client.updateConversation(id, {
        pinned: nextPinned,
      });
      set((prev) => ({
        conversations: upsertConversation(prev.conversations, updated),
      }));
      return updated;
    },

    async deleteConversation(id: string) {
      await client.deleteConversation(id);
      set((prev) => {
        const nextMessages = { ...prev.messagesByConv };
        delete nextMessages[id];
        return {
          conversations: prev.conversations.filter((c) => c.id !== id),
          messagesByConv: nextMessages,
          activeConversationId:
            prev.activeConversationId === id ? null : prev.activeConversationId,
        };
      });
    },

    async sendMessage(rawText: string) {
      const text = rawText.trim();
      if (!text || get().isStreaming) {
        return;
      }

      const initialConvId = get().activeConversationId;
      let bucketKey = initialConvId ?? DRAFT_CONVERSATION_KEY;
      const nowIso = new Date().toISOString();

      const clientMessageId = generateId("cli");
      let userMessageId = generateId("usr");
      let assistantMessageId = generateId("ast");

      const existingMessages = get().messagesByConv[bucketKey] ?? [];
      const parentId =
        existingMessages.length > 0
          ? existingMessages[existingMessages.length - 1].id
          : "";

      const optimisticUserMessage: Message = {
        id: userMessageId,
        parent_id: parentId,
        role: "user",
        status: "completed",
        parts: [{ id: generateId("p"), type: "text", text }],
        created_at: nowIso,
      };

      const optimisticAssistantMessage: Message = {
        id: assistantMessageId,
        parent_id: userMessageId,
        role: "assistant",
        status: "streaming",
        parts: [],
        created_at: nowIso,
      };

      const abortController = createAbortController();
      let receivedTerminalEvent = false;
      let streamConvId: string | null = initialConvId;

      set((prev) => ({
        messagesByConv: {
          ...prev.messagesByConv,
          [bucketKey]: [
            ...(prev.messagesByConv[bucketKey] ?? []),
            optimisticUserMessage,
            optimisticAssistantMessage,
          ],
        },
        isStreaming: true,
        activeRunId: null,
        abortController,
        lastError: null,
      }));

      const handleEvent = (ev: SSEEvent) => {
        switch (ev.type) {
          case "run.started": {
            const prevBucketKey = bucketKey;
            const prevUserMsgId = userMessageId;
            const prevAssistantMsgId = assistantMessageId;

            const nextUserMsgId = ev.user_message_id || prevUserMsgId;
            const nextAssistantMsgId =
              ev.assistant_message_id || prevAssistantMsgId;
            const resolvedConvId = ev.conversation_id;

            userMessageId = nextUserMsgId;
            assistantMessageId = nextAssistantMsgId;
            streamConvId = resolvedConvId;
            bucketKey = resolvedConvId;

            set((prev) => {
              const sourceList = prev.messagesByConv[prevBucketKey] ?? [];
              const patchedList = sourceList.map((msg) => {
                if (msg.id === prevUserMsgId) {
                  return { ...msg, id: nextUserMsgId };
                }
                if (msg.id === prevAssistantMsgId) {
                  return {
                    ...msg,
                    id: nextAssistantMsgId,
                    parent_id: nextUserMsgId,
                  };
                }
                return msg;
              });

              const nextMessagesByConv = { ...prev.messagesByConv };
              if (prevBucketKey !== resolvedConvId) {
                delete nextMessagesByConv[prevBucketKey];
              }
              nextMessagesByConv[resolvedConvId] = patchedList;

              const existingConv = prev.conversations.find(
                (c) => c.id === resolvedConvId,
              );
              const ts = new Date().toISOString();
              const nextConv: Conversation = existingConv
                ? {
                    ...existingConv,
                    is_streaming: true,
                    active_run_id: ev.run_id,
                    updated_at: ts,
                  }
                : {
                    id: resolvedConvId,
                    profile: prev.selectedProfile || "assistant",
                    title: text.length > 36 ? `${text.slice(0, 36)}…` : text,
                    pinned: false,
                    is_streaming: true,
                    active_run_id: ev.run_id,
                    created_at: ts,
                    updated_at: ts,
                  };

              const shouldActivate =
                ev.is_new_conversation || prev.activeConversationId === null;

              return {
                activeConversationId: shouldActivate
                  ? resolvedConvId
                  : prev.activeConversationId,
                activeRunId: ev.run_id,
                messagesByConv: nextMessagesByConv,
                conversations: upsertConversation(prev.conversations, nextConv),
              };
            });
            break;
          }

          case "reasoning.start": {
            set((prev) => ({
              messagesByConv: updateMessageById(
                prev.messagesByConv,
                bucketKey,
                assistantMessageId,
                (msg) => ({
                  ...msg,
                  parts: ensureTextOrReasoningPart(
                    msg.parts,
                    ev.part_id,
                    "reasoning",
                  ),
                }),
              ),
            }));
            break;
          }

          case "reasoning.delta": {
            set((prev) => ({
              messagesByConv: updateMessageById(
                prev.messagesByConv,
                bucketKey,
                assistantMessageId,
                (msg) => ({
                  ...msg,
                  parts: ensureTextOrReasoningPart(
                    msg.parts,
                    ev.part_id,
                    "reasoning",
                    ev.delta,
                  ),
                }),
              ),
            }));
            break;
          }

          case "reasoning.end": {
            break;
          }

          case "text.start": {
            set((prev) => ({
              messagesByConv: updateMessageById(
                prev.messagesByConv,
                bucketKey,
                assistantMessageId,
                (msg) => ({
                  ...msg,
                  parts: ensureTextOrReasoningPart(
                    msg.parts,
                    ev.part_id,
                    "text",
                  ),
                }),
              ),
            }));
            break;
          }

          case "text.delta": {
            set((prev) => ({
              messagesByConv: updateMessageById(
                prev.messagesByConv,
                bucketKey,
                assistantMessageId,
                (msg) => ({
                  ...msg,
                  parts: ensureTextOrReasoningPart(
                    msg.parts,
                    ev.part_id,
                    "text",
                    ev.delta,
                  ),
                }),
              ),
            }));
            break;
          }

          case "text.end": {
            break;
          }

          case "tool.start": {
            set((prev) => ({
              messagesByConv: updateMessageById(
                prev.messagesByConv,
                bucketKey,
                assistantMessageId,
                (msg) => ({
                  ...msg,
                  parts: upsertToolPart(
                    msg.parts,
                    ev.part_id,
                    () => ({
                      id: ev.part_id,
                      type: "tool",
                      tool_call_id: ev.tool_call_id,
                      name: ev.name,
                      state: "running",
                      input: ev.input,
                    }),
                    (existing) => ({
                      ...existing,
                      tool_call_id: ev.tool_call_id,
                      name: ev.name,
                      state: "running",
                      input: ev.input,
                    }),
                  ),
                }),
              ),
            }));
            break;
          }

          case "tool.update": {
            set((prev) => ({
              messagesByConv: updateMessageById(
                prev.messagesByConv,
                bucketKey,
                assistantMessageId,
                (msg) => ({
                  ...msg,
                  parts: upsertToolPart(
                    msg.parts,
                    ev.part_id,
                    () => ({
                      id: ev.part_id,
                      type: "tool",
                      tool_call_id: ev.tool_call_id,
                      name: "",
                      state: "running",
                      progress_text: ev.text,
                    }),
                    (existing) => ({
                      ...existing,
                      progress_text: ev.text,
                    }),
                  ),
                }),
              ),
            }));
            break;
          }

          case "tool.end": {
            set((prev) => ({
              messagesByConv: updateMessageById(
                prev.messagesByConv,
                bucketKey,
                assistantMessageId,
                (msg) => ({
                  ...msg,
                  parts: upsertToolPart(
                    msg.parts,
                    ev.part_id,
                    () => ({
                      id: ev.part_id,
                      type: "tool",
                      tool_call_id: ev.tool_call_id,
                      name: ev.name,
                      state: ev.state,
                      duration_ms: ev.duration_ms,
                      output: ev.output,
                      error: ev.error,
                    }),
                    (existing) => ({
                      ...existing,
                      name: ev.name || existing.name,
                      state: ev.state,
                      duration_ms: ev.duration_ms,
                      output: ev.output,
                      error: ev.error,
                    }),
                  ),
                }),
              ),
            }));
            break;
          }

          case "conversation.updated": {
            set((prev) => {
              const target = prev.conversations.find(
                (c) => c.id === ev.conversation_id,
              );
              if (!target) {
                return prev;
              }
              return {
                conversations: upsertConversation(prev.conversations, {
                  ...target,
                  title: ev.title,
                  updated_at: ev.updated_at || target.updated_at,
                }),
              };
            });
            break;
          }

          case "run.completed": {
            receivedTerminalEvent = true;
            const finalStatus =
              ev.finish_reason === "aborted" ? "aborted" : "completed";
            set((prev) => ({
              messagesByConv: updateMessageById(
                prev.messagesByConv,
                bucketKey,
                assistantMessageId,
                (msg) => ({
                  ...msg,
                  id: ev.assistant_message_id || msg.id,
                  status: finalStatus,
                  usage: ev.usage ?? msg.usage,
                }),
              ),
              conversations: prev.conversations.map((c) =>
                c.id === (ev.conversation_id || streamConvId)
                  ? { ...c, is_streaming: false, active_run_id: "" }
                  : c,
              ),
              isStreaming: false,
              activeRunId: null,
              abortController: null,
            }));
            break;
          }

          case "run.error": {
            receivedTerminalEvent = true;
            set((prev) => ({
              messagesByConv: updateMessageById(
                prev.messagesByConv,
                bucketKey,
                assistantMessageId,
                (msg) => ({
                  ...msg,
                  status: "error",
                  error_message: ev.message,
                }),
              ),
              conversations: prev.conversations.map((c) =>
                c.id === streamConvId
                  ? { ...c, is_streaming: false, active_run_id: "" }
                  : c,
              ),
              isStreaming: false,
              activeRunId: null,
              abortController: null,
              lastError: ev.message,
            }));
            break;
          }
        }
      };

      try {
        await client.streamChat(
          {
            conversation_id: initialConvId ?? "",
            profile: initialConvId ? undefined : get().selectedProfile,
            client_message_id: clientMessageId,
            parts: [{ type: "text", text }],
          },
          {
            signal: abortController.signal,
            onEvent: handleEvent,
          },
        );
      } catch (err) {
        receivedTerminalEvent = true;
        const aborted = isAbortError(err) || abortController.signal.aborted;
        const errMsg = formatErrorMessage(err);

        set((prev) => ({
          messagesByConv: updateMessageById(
            prev.messagesByConv,
            bucketKey,
            assistantMessageId,
            (msg) => ({
              ...msg,
              status: aborted ? "aborted" : "error",
              error_message: aborted ? undefined : errMsg,
            }),
          ),
          conversations: prev.conversations.map((c) =>
            c.id === streamConvId
              ? { ...c, is_streaming: false, active_run_id: "" }
              : c,
          ),
          isStreaming: false,
          activeRunId: null,
          abortController: null,
          lastError: aborted ? prev.lastError : errMsg,
        }));
      } finally {
        if (!receivedTerminalEvent) {
          const aborted = abortController.signal.aborted;
          set((prev) => ({
            messagesByConv: updateMessageById(
              prev.messagesByConv,
              bucketKey,
              assistantMessageId,
              (msg) =>
                msg.status === "streaming"
                  ? { ...msg, status: aborted ? "aborted" : "completed" }
                  : msg,
            ),
            conversations: prev.conversations.map((c) =>
              c.id === streamConvId
                ? { ...c, is_streaming: false, active_run_id: "" }
                : c,
            ),
            isStreaming: false,
            activeRunId: null,
            abortController: null,
          }));
        }
      }
    },

    async stopGeneration() {
      const { abortController, activeConversationId, activeRunId } = get();
      if (abortController) {
        abortController.abort();
      }

      const convKey = activeConversationId ?? DRAFT_CONVERSATION_KEY;
      set((prev) => {
        const list = prev.messagesByConv[convKey];
        let nextMessagesByConv = prev.messagesByConv;
        if (list && list.length > 0) {
          const last = list[list.length - 1];
          if (last.role === "assistant" && last.status === "streaming") {
            const nextList = list.slice();
            nextList[nextList.length - 1] = { ...last, status: "aborted" };
            nextMessagesByConv = {
              ...prev.messagesByConv,
              [convKey]: nextList,
            };
          }
        }
        return {
          messagesByConv: nextMessagesByConv,
          conversations: prev.conversations.map((c) =>
            c.id === activeConversationId
              ? { ...c, is_streaming: false, active_run_id: "" }
              : c,
          ),
          isStreaming: false,
          activeRunId: null,
          abortController: null,
        };
      });

      if (activeConversationId) {
        try {
          await client.stopRun(
            activeConversationId,
            activeRunId ?? undefined,
          );
        } catch {
          // Best-effort server-side stop; local stream is already aborted.
        }
      }
    },

    clearError() {
      set({ lastError: null });
    },
  }));
}
