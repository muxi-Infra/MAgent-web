import { describe, expect, it, vi } from "vitest";
import type { ReadableStreamLike } from "../platform";
import { parseSSEStream } from "../sse";
import type { SSEEvent } from "../types";

function encodeUtf8(str: string): Uint8Array {
  const Encoder = (
    globalThis as unknown as {
      TextEncoder: new () => { encode(input: string): Uint8Array };
    }
  ).TextEncoder;
  return new Encoder().encode(str);
}

function createChunkedStream(
  chunks: Uint8Array[],
  onRelease?: () => void,
): ReadableStreamLike {
  let index = 0;
  return {
    getReader() {
      return {
        async read() {
          if (index >= chunks.length) {
            return { done: true, value: undefined };
          }
          const value = chunks[index++];
          return { done: false, value };
        },
        releaseLock() {
          onRelease?.();
        },
      };
    },
  };
}

describe("parseSSEStream", () => {
  it("parses a complete multi-event SSE stream with [DONE]", async () => {
    const payload = [
      "event: run.started",
      'data: {"type":"run.started","run_id":"run_1","conversation_id":"conv_1","assistant_message_id":"msg_a1","model":"gpt-4o-mini","is_new_conversation":true}',
      "",
      ": ping",
      "",
      "event: reasoning.start",
      'data: {"type":"reasoning.start","part_id":"p_1"}',
      "",
      "event: reasoning.delta",
      'data: {"type":"reasoning.delta","part_id":"p_1","delta":"思考中..."}',
      "",
      "event: text.start",
      'data: {"type":"text.start","part_id":"p_2"}',
      "",
      "event: text.delta",
      'data: {"type":"text.delta","part_id":"p_2","delta":"你好，世界！"}',
      "",
      "event: run.completed",
      'data: {"type":"run.completed","run_id":"run_1","conversation_id":"conv_1","finish_reason":"stop","usage":{"input_tokens":10,"output_tokens":20}}',
      "",
      "data: [DONE]",
      "",
      "",
    ].join("\n");

    const released = vi.fn();
    const events: SSEEvent[] = [];
    const onDone = vi.fn();
    const onError = vi.fn();

    await parseSSEStream(createChunkedStream([encodeUtf8(payload)], released), {
      onEvent: (ev) => events.push(ev),
      onDone,
      onError,
    });

    expect(onError).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(released).toHaveBeenCalledTimes(1);
    expect(events).toHaveLength(6);
    expect(events[0]).toMatchObject({
      type: "run.started",
      conversation_id: "conv_1",
      is_new_conversation: true,
    });
    expect(events[2]).toEqual({
      type: "reasoning.delta",
      part_id: "p_1",
      delta: "思考中...",
    });
    expect(events[4]).toEqual({
      type: "text.delta",
      part_id: "p_2",
      delta: "你好，世界！",
    });
    expect(events[5]).toMatchObject({
      type: "run.completed",
      finish_reason: "stop",
      usage: { input_tokens: 10, output_tokens: 20 },
    });
  });

  it("handles 1-byte chunks splitting multi-byte UTF-8 Chinese/emoji and CRLF delimiters", async () => {
    const text = "你可以把 Go 的 context 想象成取餐号牌 🚀";
    const frame1 =
      `event: text.delta\r\n` +
      `data: {"type":"text.delta","part_id":"p_1","delta":"${text}"}\r\n\r\n`;
    const frame2 = `: ping\r\n\r\ndata: [DONE]\r\n\r\n`;
    const allBytes = encodeUtf8(frame1 + frame2);

    // Split into 1-byte chunks to stress-test UTF-8 decoder & \r\n\r\n boundary buffering
    const singleByteChunks: Uint8Array[] = [];
    for (let i = 0; i < allBytes.byteLength; i++) {
      singleByteChunks.push(allBytes.slice(i, i + 1));
    }

    const events: SSEEvent[] = [];
    const onDone = vi.fn();
    const onError = vi.fn();

    await parseSSEStream(createChunkedStream(singleByteChunks), {
      onEvent: (ev) => events.push(ev),
      onDone,
      onError,
    });

    expect(onError).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(events).toEqual([
      {
        type: "text.delta",
        part_id: "p_1",
        delta: text,
      },
    ]);
  });

  it("supports multi-line data fields and infers event type from event header when absent", async () => {
    const payload = [
      "event: text.delta",
      'data: {"part_id":"p_9",',
      'data: "delta":"hello\\nworld"}',
      "",
      "data: [DONE]",
      "",
      "",
    ].join("\n");

    const events: SSEEvent[] = [];
    await parseSSEStream(createChunkedStream([encodeUtf8(payload)]), {
      onEvent: (ev) => events.push(ev),
    });

    expect(events).toEqual([
      {
        type: "text.delta",
        part_id: "p_9",
        delta: "hello\nworld",
      },
    ]);
  });

  it("reports malformed JSON frames via onError without aborting subsequent events", async () => {
    const payload = [
      "event: text.delta",
      "data: {invalid-json",
      "",
      "event: text.delta",
      'data: {"type":"text.delta","part_id":"p_1","delta":"recovered"}',
      "",
      "data: [DONE]",
      "",
      "",
    ].join("\n");

    const events: SSEEvent[] = [];
    const onError = vi.fn();

    await parseSSEStream(createChunkedStream([encodeUtf8(payload)]), {
      onEvent: (ev) => events.push(ev),
      onError,
    });

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][1]).toBe("{invalid-json");
    expect(events).toEqual([
      {
        type: "text.delta",
        part_id: "p_1",
        delta: "recovered",
      },
    ]);
  });
});
