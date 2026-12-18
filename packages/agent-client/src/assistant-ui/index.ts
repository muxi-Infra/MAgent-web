import type { Message, Part } from "../types";

export type ReadonlyJSONValue =
  | null
  | string
  | number
  | boolean
  | ReadonlyJSONObject
  | ReadonlyJSONArray;

export type ReadonlyJSONObject = {
  readonly [key: string]: ReadonlyJSONValue;
};

export type ReadonlyJSONArray = readonly ReadonlyJSONValue[];

export type AssistantUIMessageStatus =
  | { readonly type: "running" }
  | { readonly type: "complete"; readonly reason: "stop" | "unknown" }
  | {
      readonly type: "incomplete";
      readonly reason:
        | "cancelled"
        | "tool-calls"
        | "length"
        | "content-filter"
        | "other"
        | "error";
      readonly error?: ReadonlyJSONValue;
    };

export type AssistantUIContentPart =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "reasoning"; readonly text: string }
  | { readonly type: "image"; readonly image: string }
  | {
      readonly type: "tool-call";
      readonly toolCallId: string;
      readonly toolName: string;
      readonly args: ReadonlyJSONObject;
      readonly argsText: string;
      readonly result?: unknown;
      readonly isError?: boolean;
    };

export interface AssistantUIThreadMessageLike {
  readonly id: string;
  readonly role: "user" | "assistant";
  readonly createdAt: Date;
  readonly content: readonly AssistantUIContentPart[];
  readonly status?: AssistantUIMessageStatus;
  readonly metadata: {
    readonly custom: Record<string, unknown>;
  };
}

function toJsonObject(value: unknown): ReadonlyJSONObject {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as ReadonlyJSONObject;
  }
  return {};
}

function stringifyArgs(value: unknown): string {
  if (value === undefined) {
    return "{}";
  }
  if (typeof value === "string") {
    return value;
  }
  try {
    return JSON.stringify(value);
  } catch {
    return "{}";
  }
}

function mapPart(part: Part): AssistantUIContentPart {
  switch (part.type) {
    case "text":
      return { type: "text", text: part.text };
    case "reasoning":
      return { type: "reasoning", text: part.text };
    case "image":
      return { type: "image", image: part.url };
    case "tool":
      return {
        type: "tool-call",
        toolCallId: part.tool_call_id || part.id,
        toolName: part.name,
        args: toJsonObject(part.input),
        argsText: stringifyArgs(part.input),
        result: part.state === "error" ? (part.error ?? part.output) : part.output,
        isError: part.state === "error",
      };
  }
}

function mapAssistantStatus(msg: Message): AssistantUIMessageStatus {
  switch (msg.status) {
    case "streaming":
      return { type: "running" };
    case "completed":
      return { type: "complete", reason: "stop" };
    case "aborted":
      return { type: "incomplete", reason: "cancelled" };
    case "error":
      return {
        type: "incomplete",
        reason: "error",
        error: msg.error_message ?? "Generation failed",
      };
  }
}

/**
 * Pure converter from MAgent Message to assistant-ui ThreadMessageLike.
 * Has zero runtime dependency on @assistant-ui/react or @assistant-ui/react-native,
 * allowing both Web and React Native apps to share it cleanly.
 */
export function toThreadMessageLike(
  msg: Message,
): AssistantUIThreadMessageLike {
  const createdAt = msg.created_at ? new Date(msg.created_at) : new Date();
  const content: AssistantUIContentPart[] = msg.parts.map(mapPart);

  return {
    id: msg.id,
    role: msg.role,
    createdAt: Number.isNaN(createdAt.getTime()) ? new Date() : createdAt,
    content,
    status: msg.role === "assistant" ? mapAssistantStatus(msg) : undefined,
    metadata: {
      custom: {
        status: msg.status,
        parentId: msg.parent_id,
        usage: msg.usage,
        errorMessage: msg.error_message,
      },
    },
  };
}
