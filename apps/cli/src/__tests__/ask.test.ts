import { Readable } from "node:stream";
import type { AgentClient, StreamChatOptions } from "@muxi/agent-client/vanilla";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_CLI_CONFIG } from "../config/types.js";
import { runAskMode } from "../modes/ask.js";

function createMockClient(
  streamImpl: (req: unknown, opts: StreamChatOptions) => Promise<void>,
): AgentClient {
  return {
    healthz: vi.fn(async () => ({ status: "ok", profiles: ["assistant"], version: "0.1.0" })),
    getProfiles: vi.fn(async () => ({ items: [] })),
    listConversations: vi.fn(async () => ({ items: [], next_cursor: "", has_more: false })),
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
    stopRun: vi.fn(async (_convId, runId) => ({ stopped: true, run_id: runId })),
    streamChat: vi.fn(streamImpl),
  };
}

describe("magent ask mode", () => {
  it("streams text to stdout, prints raw SSE frames with --debug-sse, and combines piped stdin", async () => {
    const receivedPrompts: string[] = [];
    const client = createMockClient(async (req, opts) => {
      const r = req as { parts?: Array<{ text?: string }> };
      receivedPrompts.push(r.parts?.[0]?.text ?? "");
      opts.onEvent({
        type: "run.started",
        run_id: "run_ask_1",
        conversation_id: "conv_ask_1",
        assistant_message_id: "msg_1",
        model: "gpt-4o-mini",
      });
      opts.onEvent({ type: "reasoning.start", part_id: "r1" });
      opts.onEvent({ type: "reasoning.delta", part_id: "r1", delta: "先分析" });
      opts.onEvent({ type: "reasoning.end", part_id: "r1" });
      opts.onEvent({ type: "text.start", part_id: "t1" });
      opts.onEvent({ type: "text.delta", part_id: "t1", delta: "结论是 OK" });
      opts.onEvent({ type: "text.end", part_id: "t1" });
      opts.onEvent({
        type: "run.completed",
        run_id: "run_ask_1",
        conversation_id: "conv_ask_1",
        finish_reason: "stop",
        usage: { input_tokens: 12, output_tokens: 8 },
      });
    });

    const stdin = Object.assign(Readable.from(["diff --git a/a.go b/a.go"]), {
      isTTY: false,
    });
    let stdoutBuf = "";
    let stderrBuf = "";

    const res = await runAskMode({
      client,
      config: DEFAULT_CLI_CONFIG,
      flags: { debugSse: true },
      prompt: "review 一下",
      io: {
        stdin,
        stdout: { write: (s) => (stdoutBuf += s) },
        stderr: { write: (s) => (stderrBuf += s) },
      },
    });

    expect(res.exitCode).toBe(0);
    expect(receivedPrompts[0]).toBe("diff --git a/a.go b/a.go\n\nreview 一下");
    expect(stdoutBuf).toBe("结论是 OK\n");
    expect(stderrBuf).toContain("[sse] run.started");
    expect(stderrBuf).toContain("conv=conv_ask_1");
  });

  it("outputs clean JSON when --json is enabled", async () => {
    const client = createMockClient(async (_req, opts) => {
      opts.onEvent({
        type: "run.started",
        run_id: "run_j",
        conversation_id: "conv_j",
        assistant_message_id: "msg_j",
        model: "gpt-4o-mini",
      });
      opts.onEvent({ type: "text.delta", part_id: "t1", delta: "JSON body" });
      opts.onEvent({
        type: "run.completed",
        run_id: "run_j",
        conversation_id: "conv_j",
        finish_reason: "stop",
      });
    });

    const stdin = Object.assign(Readable.from([]), { isTTY: true });
    let stdoutBuf = "";
    const res = await runAskMode({
      client,
      config: DEFAULT_CLI_CONFIG,
      flags: { json: true },
      prompt: "hi",
      io: {
        stdin,
        stdout: { write: (s) => (stdoutBuf += s) },
        stderr: { write: () => {} },
      },
    });

    expect(res.exitCode).toBe(0);
    const parsed = JSON.parse(stdoutBuf);
    expect(parsed.conversation_id).toBe("conv_j");
    expect(parsed.text).toBe("JSON body");
  });

  it("aborts cleanly on SIGINT and invokes stopRun", async () => {
    let triggerSigint: (() => void) | undefined;
    const client = createMockClient(async (_req, opts) => {
      opts.onEvent({
        type: "run.started",
        run_id: "run_abort",
        conversation_id: "conv_abort",
        assistant_message_id: "msg_a",
        model: "gpt-4o-mini",
      });
      await new Promise<void>((_resolve, reject) => {
        const check = setInterval(() => {
          if (opts.signal?.aborted) {
            clearInterval(check);
            const err = new Error("Aborted");
            err.name = "AbortError";
            reject(err);
          }
        }, 5);
        setTimeout(() => triggerSigint?.(), 10);
      });
    });

    const stdin = Object.assign(Readable.from([]), { isTTY: true });
    const res = await runAskMode({
      client,
      config: DEFAULT_CLI_CONFIG,
      flags: {},
      prompt: "long task",
      io: {
        stdin,
        stdout: { write: () => {} },
        stderr: { write: () => {} },
        registerSigint: (handler) => {
          triggerSigint = handler;
          return () => {};
        },
      },
    });

    expect(res.exitCode).toBe(130);
    expect(client.stopRun).toHaveBeenCalledWith("conv_abort", "run_abort");
  });
});
