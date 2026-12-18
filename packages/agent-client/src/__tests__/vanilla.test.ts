import { describe, expect, it, vi } from "vitest";
import {
  createAgentVanillaStore,
  selectActiveMessages,
  type AgentClient,
  type StreamChatOptions,
} from "../vanilla";

describe("@muxi/agent-client/vanilla", () => {
  it("runs full store lifecycle via zustand/vanilla without React", async () => {
    const client: AgentClient = {
      healthz: vi.fn(async () => ({
        status: "ok",
        profiles: ["assistant"],
        version: "0.1.0",
      })),
      getProfiles: vi.fn(async () => ({
        items: [
          {
            name: "assistant",
            display_name: "AI 助手",
            description: "通用助手",
            model: "gpt-4o-mini",
            welcome_message: "你好",
            suggested_prompts: [],
          },
        ],
      })),
      listConversations: vi.fn(async () => ({
        items: [],
        next_cursor: "",
        has_more: false,
      })),
      createConversation: vi.fn(async () => {
        throw new Error("unused");
      }),
      getConversation: vi.fn(async (id) => ({
        id,
        profile: "assistant",
        title: "Test",
        pinned: false,
        is_streaming: false,
        active_run_id: "",
        created_at: "2026-12-18T00:00:00Z",
        updated_at: "2026-12-18T00:00:00Z",
      })),
      updateConversation: vi.fn(async (id, patch) => ({
        id,
        profile: "assistant",
        title: patch.title ?? "Test",
        pinned: patch.pinned ?? false,
        is_streaming: false,
        active_run_id: "",
        created_at: "2026-12-18T00:00:00Z",
        updated_at: "2026-12-18T00:00:00Z",
      })),
      deleteConversation: vi.fn(async () => {}),
      listMessages: vi.fn(async (conversationId) => ({
        conversation_id: conversationId,
        items: [],
        is_streaming: false,
        streaming_message: null,
        next_cursor: "",
        has_more: false,
      })),
      stopRun: vi.fn(async (_id, runId) => ({ stopped: true, run_id: runId })),
      streamChat: vi.fn(async (_req, opts: StreamChatOptions) => {
        opts.onEvent({
          type: "run.started",
          run_id: "run_1",
          conversation_id: "conv_vanilla_1",
          assistant_message_id: "msg_a1",
          model: "gpt-4o-mini",
          is_new_conversation: true,
        });
        opts.onEvent({ type: "text.start", part_id: "p1" });
        opts.onEvent({ type: "text.delta", part_id: "p1", delta: "Hello vanilla!" });
        opts.onEvent({ type: "text.end", part_id: "p1" });
        opts.onEvent({
          type: "run.completed",
          run_id: "run_1",
          conversation_id: "conv_vanilla_1",
          finish_reason: "stop",
        });
      }),
    };

    const store = createAgentVanillaStore(client);
    const transitions: string[] = [];
    const unsub = store.subscribe((next) => {
      if (next.activeConversationId) {
        transitions.push(next.activeConversationId);
      }
    });

    await store.getState().sendMessage("Hi");
    unsub();

    expect(store.getState().activeConversationId).toBe("conv_vanilla_1");
    expect(transitions).toContain("conv_vanilla_1");
    const msgs = selectActiveMessages(store.getState());
    expect(msgs).toHaveLength(2);
    expect(msgs[1].parts[0]).toEqual({
      id: "p1",
      type: "text",
      text: "Hello vanilla!",
    });
  });
});
