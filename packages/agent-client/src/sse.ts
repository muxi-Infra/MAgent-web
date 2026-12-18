import {
  createUtf8Decoder,
  type ReadableStreamLike,
} from "./platform";
import type { SSEEvent } from "./types";

export interface SSEParseCallbacks {
  onEvent: (event: SSEEvent) => void;
  onError?: (error: Error, rawData?: string) => void;
  onDone?: () => void;
}

function dispatchFrame(
  rawFrame: string,
  callbacks: SSEParseCallbacks,
): "done" | "continue" {
  const lines = rawFrame.split("\n");
  let eventName: string | undefined;
  const dataLines: string[] = [];

  for (const line of lines) {
    if (!line || line.startsWith(":")) {
      continue;
    }
    const colonIndex = line.indexOf(":");
    const field = colonIndex === -1 ? line : line.slice(0, colonIndex);
    let value = colonIndex === -1 ? "" : line.slice(colonIndex + 1);
    if (value.startsWith(" ")) {
      value = value.slice(1);
    }

    if (field === "event") {
      eventName = value;
    } else if (field === "data") {
      dataLines.push(value);
    }
  }

  if (dataLines.length === 0) {
    return "continue";
  }

  const data = dataLines.join("\n");
  if (data === "[DONE]") {
    callbacks.onDone?.();
    return "done";
  }

  try {
    const parsed = JSON.parse(data) as Record<string, unknown>;
    if (
      parsed &&
      typeof parsed === "object" &&
      typeof parsed.type !== "string" &&
      eventName
    ) {
      parsed.type = eventName;
    }
    callbacks.onEvent(parsed as unknown as SSEEvent);
  } catch (err) {
    const error =
      err instanceof Error
        ? err
        : new Error(`Failed to parse SSE JSON frame: ${String(err)}`);
    callbacks.onError?.(error, data);
  }

  return "continue";
}

/**
 * Streaming SSE parser built on ReadableStreamLike + UTF-8 TextDecoder({ stream: true }).
 * Handles arbitrary chunk boundaries, multi-byte UTF-8 sequences, \r\n\r\n and \n\n
 * delimiters, : ping heartbeat comments, multi-line data fields, and data: [DONE].
 */
export async function parseSSEStream(
  stream: ReadableStreamLike,
  callbacks: SSEParseCallbacks,
): Promise<void> {
  const reader = stream.getReader();
  const decoder = createUtf8Decoder();
  let buffer = "";
  let doneNotified = false;

  const notifyDoneOnce = () => {
    if (!doneNotified) {
      doneNotified = true;
      callbacks.onDone?.();
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (value && value.byteLength > 0) {
        buffer += decoder.decode(value, { stream: true });
      }

      if (done) {
        buffer += decoder.decode();
      }

      // Normalize \r\n -> \n safely; if a chunk ends with a lone \r (and not EOF),
      // wait for the next chunk in case it begins with \n.
      if (!done && buffer.endsWith("\r")) {
        const prefix = buffer.slice(0, -1).replace(/\r\n/g, "\n");
        buffer = `${prefix}\r`;
      } else {
        buffer = buffer.replace(/\r\n/g, "\n");
      }

      let sepIndex = buffer.indexOf("\n\n");
      while (sepIndex !== -1) {
        const frame = buffer.slice(0, sepIndex);
        buffer = buffer.slice(sepIndex + 2);
        const status = dispatchFrame(frame, {
          onEvent: callbacks.onEvent,
          onError: callbacks.onError,
          onDone: notifyDoneOnce,
        });
        if (status === "done") {
          return;
        }
        sepIndex = buffer.indexOf("\n\n");
      }

      if (done) {
        if (buffer.trim().length > 0) {
          dispatchFrame(buffer, {
            onEvent: callbacks.onEvent,
            onError: callbacks.onError,
            onDone: notifyDoneOnce,
          });
        }
        notifyDoneOnce();
        return;
      }
    }
  } finally {
    reader.releaseLock();
  }
}
