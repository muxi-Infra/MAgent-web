import { describe, expect, it, vi } from "vitest";
import type { AgentClient, StreamChatOptions } from "../api";
import { toThreadMessageLike } from "../assistant-ui";
import { AgentApiError } from "../errors";
import {
  createAgentStore,
  DRAFT_CONVERSATION_KEY,
  selectActiveMessages,
} from "../store";
import type { ChatRequest, Conversation, Message, SSEEvent } from "../types";

function createMockClient(
  overrides: Partial<AgentClient> = {},
): AgentClient {
  return {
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
          welcome_message: "你好，有什么我可以帮你的？",
          suggested_prompts: ["解释一下 Go context"],
        },
      ],
    })),
    listConversations: vi.fn(async () => ({
      items: [],
      next_cursor: "",
      has_more: false,
    })),
    createConversation: vi.fn(async () => {
      throw new Error("should not be called for lazy draft creation");
    }),
    getConversation: vi.fn(async (id: string) => ({
      id,
      profile: "assistant",
      title: "Test",
      pinned: false,
      is_streaming: false,
      active_run_id: "",
      created_at: "2026-12-18T07:00:00Z",
      updated_at: "2026-12-18T07:00:00Z",
    })),
    updateConversation: vi.fn(async (id, patch) => ({
      id,
      profile: "assistant",
      title: patch.title ?? "Test",
      pinned: patch.pinned ?? false,
      is_streaming: false,
      active_run_id: "",
      created_at: "2026-12-18T07:00:00Z",
      updated_at: "2026-12-18T07:05:00Z",
    })),
    deleteConversation: vi.fn(async () => {}),
    listMessages: vi.fn(async (conversationId: string) => ({
      conversation_id: conversationId,
      items: [],
      is_streaming: false,
      streaming_message: null,
      next_cursor: "",
      has_more: false,
    })),
    stopRun: vi.fn(async (_convId, runId) => ({
      stopped: true,
      run_id: runId,
    })),
    streamChat: vi.fn(async () => {}),
    ...overrides,
  };
}

describe("createAgentStore", () => {
  it("lazily creates a conversation on run.started, streams reasoning+text deltas, and updates title", async () => {
    const events: SSEEvent[] = [
      {
        type: "run.started",
        run_id: "run_100",
        conversation_id: "conv_new_1",
        user_message_id: "msg_u1",
        assistant_message_id: "msg_a1",
        model: "gpt-4o-mini",
        is_new_conversation: true,
      },
      { type: "reasoning.start", part_id: "p_r1" },
      { type: "reasoning.delta", part_id: "p_r1", delta: "先想" },
      { type: "reasoning.delta", part_id: "p_r1", delta: "一个类比" },
      { type: "reasoning.end", part_id: "p_r1" },
      { type: "text.start", part_id: "p_t1" },
      { type: "text.delta", part_id: "p_t1", delta: "Go 的 context " },
      { type: "text.delta", part_id: "p_t1", delta: "像取餐号牌。" },
      { type: "text.end", part_id: "p_t1" },
      {
        type: "conversation.updated",
        conversation_id: "conv_new_1",
        title: "Go context 通俗解释",
        updated_at: "2026-12-18T07:01:12Z",
      },
      {
        type: "run.completed",
        run_id: "run_100",
        conversation_id: "conv_new_1",
        finish_reason: "stop",
        usage: { input_tokens: 120, output_tokens: 45 },
      },
    ];

    const client = createMockClient({
      streamChat: vi.fn(async (_req: ChatRequest, opts: StreamChatOptions) => {
        for (const ev of events) {
          opts.onEvent(ev);
        }
        opts.onDone?.();
      }),
    });

    const store = createAgentStore(client);

    // Clicking new conversation does NOT hit createConversation API
    store.getState().startNewConversation();
    expect(client.createConversation).not.toHaveBeenCalled();
    expect(store.getState().activeConversationId).toBeNull();

    await store.getState().sendMessage("解释一下 Go context");

    const state = store.getState();
    expect(state.activeConversationId).toBe("conv_new_1");
    expect(state.messagesByConv[DRAFT_CONVERSATION_KEY]).toBeUndefined();
    expect(state.isStreaming).toBe(false);
    expect(state.activeRunId).toBeNull();
    expect(state.lastError).toBeNull();

    expect(state.conversations).toHaveLength(1);
    expect(state.conversations[0]).toMatchObject({
      id: "conv_new_1",
      title: "Go context 通俗解释",
      is_streaming: false,
    });

    const msgs = selectActiveMessages(state);
    expect(msgs).toHaveLength(2);
    expect(msgs[0]).toMatchObject({
      id: "msg_u1",
      role: "user",
      status: "completed",
      parts: [{ type: "text", text: "解释一下 Go context" }],
    });
    expect(msgs[1]).toMatchObject({
      id: "msg_a1",
      parent_id: "msg_u1",
      role: "assistant",
      status: "completed",
      usage: { input_tokens: 120, output_tokens: 45 },
      parts: [
        { id: "p_r1", type: "reasoning", text: "先想一个类比" },
        { id: "p_t1", type: "text", text: "Go 的 context 像取餐号牌。" },
      ],
    });
  });

  it("aborts controller and calls client.stopRun when stopGeneration is invoked", async () => {
    let capturedSignal: { readonly aborted: boolean } | undefined;
    let resolveStream: (() => void) | undefined;

    const client = createMockClient({
      streamChat: vi.fn(async (_req: ChatRequest, opts: StreamChatOptions) => {
        capturedSignal = opts.signal;
        opts.onEvent({
          type: "run.started",
          run_id: "run_abort_1",
          conversation_id: "conv_abort",
          assistant_message_id: "msg_ast_abort",
          model: "gpt-4o-mini",
          is_new_conversation: true,
        });
        opts.onEvent({ type: "text.start", part_id: "p_1" });
        opts.onEvent({ type: "text.delta", part_id: "p_1", delta: "部分回复" });
        await new Promise<void>((resolve) => {
          resolveStream = resolve;
        });
      }),
    });

    const store = createAgentStore(client);
    const sendPromise = store.getState().sendMessage("写一篇长文章");

    // Wait a tick for streamChat to start and emit run.started
    await Promise.resolve();

    expect(store.getState().isStreaming).toBe(true);
    expect(store.getState().activeRunId).toBe("run_abort_1");

    await store.getState().stopGeneration();

    expect(capturedSignal?.aborted).toBe(true);
    expect(client.stopRun).toHaveBeenCalledWith("conv_abort", "run_abort_1");
    expect(store.getState().isStreaming).toBe(false);

    resolveStream?.();
    await sendPromise;

    const msgs = selectActiveMessages(store.getState());
    expect(msgs[1].status).toBe("aborted");
    expect(msgs[1].parts).toEqual([
      { id: "p_1", type: "text", text: "部分回复" },
    ]);
  });

  it("handles SSE run.error and HTTP AgentApiError gracefully", async () => {
    const client = createMockClient({
      streamChat: vi.fn(async (_req: ChatRequest, opts: StreamChatOptions) => {
        opts.onEvent({
          type: "run.started",
          run_id: "run_err",
          conversation_id: "conv_err",
          assistant_message_id: "msg_err",
          model: "gpt-4o-mini",
          is_new_conversation: true,
        });
        opts.onEvent({
          type: "run.error",
          run_id: "run_err",
          code: "model_error",
          message: "模型服务繁忙，请稍后重试",
          retryable: true,
        });
      }),
    });

    const store = createAgentStore(client);
    await store.getState().sendMessage("触发错误");

    expect(store.getState().isStreaming).toBe(false);
    expect(store.getState().lastError).toBe("模型服务繁忙，请稍后重试");
    const msgs = selectActiveMessages(store.getState());
    expect(msgs[1].status).toBe("error");
    expect(msgs[1].error_message).toBe("模型服务繁忙，请稍后重试");

    // Also test non-streaming HTTP error (e.g. 409 session_busy)
    const busyClient = createMockClient({
      streamChat: vi.fn(async () => {
        throw new AgentApiError({
          status: 409,
          code: "session_busy",
          message: "该会话正在生成中",
          requestId: "req_123",
        });
      }),
    });

    const busyStore = createAgentStore(busyClient);
    await busyStore.getState().sendMessage("并发消息");
    expect(busyStore.getState().isStreaming).toBe(false);
    expect(busyStore.getState().lastError).toBe("该会话正在生成中");
    expect(selectActiveMessages(busyStore.getState())[1].status).toBe("error");
  });

  it("selectConversation loads history and appends active streaming_message snapshot", async () => {
    const histMsg: Message = {
      id: "m_1",
      parent_id: "",
      role: "user",
      status: "completed",
      parts: [{ id: "p_u", type: "text", text: "你好" }],
      created_at: "2026-12-18T07:00:00Z",
    };
    const streamingMsg: Message = {
      id: "m_2",
      parent_id: "m_1",
      role: "assistant",
      status: "streaming",
      parts: [{ id: "p_a", type: "text", text: "正在回复中..." }],
      created_at: "2026-12-18T07:00:01Z",
    };

    const conv: Conversation = {
      id: "conv_resume",
      profile: "assistant",
      title: "恢复测试",
      pinned: false,
      is_streaming: true,
      active_run_id: "run_live",
      created_at: "2026-12-18T07:00:00Z",
      updated_at: "2026-12-18T07:00:01Z",
    };

    const client = createMockClient({
      listConversations: vi.fn(async () => ({
        items: [conv],
        next_cursor: "",
        has_more: false,
      })),
      listMessages: vi.fn(async () => ({
        conversation_id: "conv_resume",
        items: [histMsg],
        is_streaming: true,
        streaming_message: streamingMsg,
        next_cursor: "",
        has_more: false,
      })),
    });

    const store = createAgentStore(client);
    await store.getState().loadConversations();
    await store.getState().selectConversation("conv_resume");

    const msgs = selectActiveMessages(store.getState());
    expect(msgs).toEqual([histMsg, streamingMsg]);
  });

  it("converts MAgent Message to assistant-ui ThreadMessageLike cleanly", () => {
    const msg: Message = {
      id: "msg_42",
      parent_id: "msg_41",
      role: "assistant",
      status: "completed",
      parts: [
        { id: "r1", type: "reasoning", text: "Thinking..." },
        { id: "t1", type: "text", text: "Final answer." },
        {
          id: "tc1",
          type: "tool",
          tool_call_id: "tc1",
          name: "search_docs",
          state: "completed",
          input: { q: "context" },
          output: { hits: 3 },
          duration_ms: 88,
        },
      ],
      usage: { input_tokens: 100, output_tokens: 50 },
      created_at: "2026-12-18T07:01:12Z",
    };

    const converted = toThreadMessageLike(msg);
    expect(converted.id).toBe("msg_42");
    expect(converted.role).toBe("assistant");
    expect(converted.status).toEqual({ type: "complete", reason: "stop" });
    expect(converted.content).toEqual([
      { type: "reasoning", text: "Thinking..." },
      { type: "text", text: "Final answer." },
      {
        type: "tool-call",
        toolCallId: "tc1",
        toolName: "search_docs",
        args: { q: "context" },
        argsText: '{"q":"context"}',
        result: { hits: 3 },
        isError: false,
      },
    ]);
    expect(converted.metadata.custom).toMatchObject({
      status: "completed",
      usage: { input_tokens: 100, output_tokens: 50 },
    });
  });
});
