import type { Terminal } from "@mariozechner/pi-tui";
import type { AgentClient, StreamChatOptions } from "@muxi/agent-client/vanilla";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_CLI_CONFIG } from "../config/types.js";
import { TuiAppController } from "../modes/tui.js";

function stripAnsi(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/\x1b_[^\x07]*\x07/g, "");
}

class VirtualTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = false;
  writes: string[] = [];
  private onInput?: (data: string) => void;
  private onResize?: () => void;
  stopped = false;

  constructor(columns = 110, rows = 28) {
    this.columns = columns;
    this.rows = rows;
  }

  start(onInput: (data: string) => void, onResize: () => void): void {
    this.onInput = onInput;
    this.onResize = onResize;
    this.stopped = false;
  }

  stop(): void {
    this.stopped = true;
  }

  async drainInput(): Promise<void> {}

  write(data: string): void {
    this.writes.push(data);
  }

  sendInput(data: string): void {
    this.onInput?.(data);
  }

  resize(columns: number, rows: number): void {
    this.columns = columns;
    this.rows = rows;
    this.onResize?.();
  }

  getPlainOutput(): string {
    return stripAnsi(this.writes.join(""));
  }

  moveBy(): void {}
  hideCursor(): void {}
  showCursor(): void {}
  clearLine(): void {}
  clearFromCursor(): void {}
  clearScreen(): void {}
  setTitle(): void {}
  setProgress(): void {}
}

function flushTimers(ms = 60): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe("TuiAppController integration (Claude Code single-column layout)", () => {
  it("renders full-width layout without sidebar, streams reasoning+text, opens /resume with Ctrl+R, scrolls via wheel, and quits cleanly", async () => {
    const term = new VirtualTerminal(110, 26);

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
            welcome_message: "你好，有什么我可以帮你的？",
            suggested_prompts: ["解释一下 Go context"],
          },
        ],
      })),
      listConversations: vi.fn(async () => ({
        items: [
          {
            id: "conv_existing",
            profile: "assistant",
            title: "历史会话标题",
            pinned: true,
            is_streaming: false,
            active_run_id: "",
            created_at: "2026-12-18T07:00:00Z",
            updated_at: "2026-12-18T07:00:00Z",
          },
        ],
        next_cursor: "",
        has_more: false,
      })),
      createConversation: vi.fn(async () => {
        throw new Error("should not eagerly create conversation");
      }),
      getConversation: vi.fn(async (id) => ({
        id,
        profile: "assistant",
        title: "历史会话标题",
        pinned: true,
        is_streaming: false,
        active_run_id: "",
        created_at: "2026-12-18T07:00:00Z",
        updated_at: "2026-12-18T07:00:00Z",
      })),
      updateConversation: vi.fn(async (id, patch) => ({
        id,
        profile: "assistant",
        title: patch.title ?? "历史会话标题",
        pinned: patch.pinned ?? false,
        is_streaming: false,
        active_run_id: "",
        created_at: "2026-12-18T07:00:00Z",
        updated_at: "2026-12-18T07:05:00Z",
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
          run_id: "run_tui_1",
          conversation_id: "conv_new_1",
          assistant_message_id: "msg_a1",
          model: "gpt-4o-mini",
          is_new_conversation: true,
        });
        opts.onEvent({ type: "reasoning.start", part_id: "r_1" });
        opts.onEvent({
          type: "reasoning.delta",
          part_id: "r_1",
          delta: "内部深度思考内容XYZ",
        });
        opts.onEvent({ type: "reasoning.end", part_id: "r_1" });
        opts.onEvent({ type: "text.start", part_id: "t_1" });
        opts.onEvent({
          type: "text.delta",
          part_id: "t_1",
          delta:
            "这是最终回复正文ABC\n\n" +
            Array.from({ length: 30 }, (_, i) => `- 第 ${i + 1} 条测试行`).join("\n"),
        });
        opts.onEvent({ type: "text.end", part_id: "t_1" });
        opts.onEvent({
          type: "conversation.updated",
          conversation_id: "conv_new_1",
          title: "Go Context 讲解",
          updated_at: "2026-12-18T07:10:00Z",
        });
        opts.onEvent({
          type: "run.completed",
          run_id: "run_tui_1",
          conversation_id: "conv_new_1",
          finish_reason: "stop",
          usage: { input_tokens: 100, output_tokens: 50 },
        });
      }),
    };

    const app = new TuiAppController({
      initialConfig: DEFAULT_CLI_CONFIG,
      terminal: term,
      client,
      useAlternateScreen: false,
      registerProcessHooks: false,
    });

    await app.start();
    await flushTimers();

    const initialOut = term.getPlainOutput();
    expect(initialOut).toContain("MAgent");
    expect(initialOut).toContain("gpt-4o-mini · assistant");
    // No permanent sidebar rendered on main screen
    expect(initialOut).not.toContain("历史会话标题");

    // Quick-send suggested prompt #1 via number key "1"
    term.writes = [];
    term.sendInput("1");
    await flushTimers(100);

    expect(app.getStore().getState().activeConversationId).toBe("conv_new_1");
    expect(term.getPlainOutput()).toContain("Go Context 讲解");
    expect(term.getPlainOutput()).not.toContain("内部深度思考内容XYZ");

    // Mouse wheel up scrolls transcript and displays Jump to bottom pill
    term.writes = [];
    term.sendInput("\x1b[<64;60;10M");
    term.sendInput("\x1b[<64;60;10M");
    await flushTimers();
    expect(app.getTranscript().isStickingToBottom()).toBe(false);
    expect(term.getPlainOutput()).toContain("Jump to bottom (click)");

    // Clicking the Jump to bottom pill returns to bottom
    const jumpBounds = app.getTranscript().getJumpButtonBounds();
    expect(jumpBounds).not.toBeNull();
    if (jumpBounds) {
      term.sendInput(
        `\x1b[<0;${jumpBounds.startCol + 2};${jumpBounds.localRow + 1}M`,
      );
      await flushTimers();
      expect(app.getTranscript().isStickingToBottom()).toBe(true);
    }

    // Toggle reasoning with Ctrl+O (\x0f)
    term.writes = [];
    term.sendInput("\x0f");
    await flushTimers();
    expect(app.isShowingReasoning()).toBe(true);

    // Press Ctrl+R (\x12) -> opens /resume session overlay showing saved conversations
    term.writes = [];
    term.sendInput("\x12");
    await flushTimers();
    expect(app.tui.hasOverlay()).toBe(true);
    expect(term.getPlainOutput()).toContain("历史会话标题");

    // Close overlay with Esc
    term.sendInput("\x1b");
    await flushTimers();
    expect(app.tui.hasOverlay()).toBe(false);

    await app.shutdown();
    expect(term.stopped).toBe(true);
  });

  it("aborts an active streaming run when user presses Esc", async () => {
    const term = new VirtualTerminal(110, 26);
    const client: AgentClient = {
      healthz: vi.fn(async () => ({
        status: "ok",
        profiles: ["assistant"],
        version: "0.1.0",
      })),
      getProfiles: vi.fn(async () => ({ items: [] })),
      listConversations: vi.fn(async () => ({
        items: [],
        next_cursor: "",
        has_more: false,
      })),
      createConversation: vi.fn(async () => {
        throw new Error("unused");
      }),
      getConversation: vi.fn(async () => {
        throw new Error("unused");
      }),
      updateConversation: vi.fn(async () => {
        throw new Error("unused");
      }),
      deleteConversation: vi.fn(async () => {}),
      listMessages: vi.fn(async () => ({
        conversation_id: "",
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
          run_id: "run_cancel_1",
          conversation_id: "conv_cancel_1",
          assistant_message_id: "msg_a1",
          model: "gpt-4o-mini",
          is_new_conversation: true,
        });
        await new Promise<void>((_resolve, reject) => {
          const timer = setInterval(() => {
            if (opts.signal?.aborted) {
              clearInterval(timer);
              const err = new Error("Aborted");
              err.name = "AbortError";
              reject(err);
            }
          }, 5);
        });
      }),
    };

    const app = new TuiAppController({
      initialConfig: DEFAULT_CLI_CONFIG,
      terminal: term,
      client,
      useAlternateScreen: false,
      registerProcessHooks: false,
    });

    await app.start();
    const sendPromise = app.getStore().getState().sendMessage("stop me");
    await flushTimers(30);
    expect(app.getStore().getState().isStreaming).toBe(true);

    term.sendInput("\x1b");
    await sendPromise;
    await flushTimers(30);

    expect(app.getStore().getState().isStreaming).toBe(false);
    expect(client.stopRun).toHaveBeenCalledWith("conv_cancel_1", "run_cancel_1");
    await app.shutdown();
  });
});
