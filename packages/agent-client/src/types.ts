export interface HealthResponse {
  status: string;
  profiles: string[];
  version: string;
}

export interface Profile {
  name: string;
  display_name: string;
  description: string;
  model: string;
  welcome_message: string;
  suggested_prompts: string[];
}

export interface ProfilesResponse {
  items: Profile[];
}

export interface Conversation {
  id: string;
  profile: string;
  title: string;
  pinned: boolean;
  is_streaming: boolean;
  active_run_id: string;
  created_at: string;
  updated_at: string;
}

export type MessageRole = "user" | "assistant";

export type MessageStatus = "streaming" | "completed" | "aborted" | "error";

export type ToolPartState = "running" | "completed" | "error";

export interface TextPart {
  id: string;
  type: "text";
  text: string;
}

export interface ReasoningPart {
  id: string;
  type: "reasoning";
  text: string;
}

export interface ToolPart {
  id: string;
  type: "tool";
  tool_call_id: string;
  name: string;
  state: ToolPartState;
  input?: unknown;
  output?: unknown;
  error?: string;
  progress_text?: string;
  duration_ms?: number;
}

export interface ImagePart {
  id: string;
  type: "image";
  mime_type: string;
  url: string;
}

export type Part = TextPart | ReasoningPart | ToolPart | ImagePart;

export interface Usage {
  input_tokens: number;
  output_tokens: number;
}

export interface Message {
  id: string;
  parent_id: string;
  role: MessageRole;
  status: MessageStatus;
  parts: Part[];
  usage?: Usage;
  error_message?: string;
  created_at: string;
}

export interface CursorPage<T> {
  items: T[];
  next_cursor: string;
  has_more: boolean;
}

export type ConversationsPage = CursorPage<Conversation>;

export interface MessagesPage {
  conversation_id: string;
  items: Message[];
  is_streaming: boolean;
  streaming_message: Message | null;
  next_cursor: string;
  has_more: boolean;
}

export type ChatInputPart =
  | { type: "text"; text: string }
  | { type: "image"; mime_type: string; url: string };

export interface ChatRequest {
  conversation_id?: string;
  profile?: string;
  client_message_id?: string;
  parent_message_id?: string;
  parts?: ChatInputPart[];
  text?: string;
}

export interface CreateConversationRequest {
  profile?: string;
  title?: string;
}

export interface UpdateConversationRequest {
  title?: string;
  pinned?: boolean;
}

export interface StopRunRequest {
  run_id?: string;
}

export interface StopRunResponse {
  stopped: boolean;
  run_id?: string;
}

export interface RunStartedEvent {
  type: "run.started";
  run_id: string;
  conversation_id: string;
  assistant_message_id: string;
  model: string;
  user_message_id?: string;
  is_new_conversation?: boolean;
}

export interface ReasoningStartEvent {
  type: "reasoning.start";
  part_id: string;
}

export interface ReasoningDeltaEvent {
  type: "reasoning.delta";
  part_id: string;
  delta: string;
}

export interface ReasoningEndEvent {
  type: "reasoning.end";
  part_id: string;
}

export interface TextStartEvent {
  type: "text.start";
  part_id: string;
}

export interface TextDeltaEvent {
  type: "text.delta";
  part_id: string;
  delta: string;
}

export interface TextEndEvent {
  type: "text.end";
  part_id: string;
}

export interface ToolStartEvent {
  type: "tool.start";
  part_id: string;
  tool_call_id: string;
  name: string;
  input?: unknown;
}

export interface ToolUpdateEvent {
  type: "tool.update";
  part_id: string;
  tool_call_id: string;
  text: string;
}

export interface ToolEndEvent {
  type: "tool.end";
  part_id: string;
  tool_call_id: string;
  name: string;
  state: ToolPartState;
  duration_ms: number;
  output?: unknown;
  error?: string;
}

export interface ConversationUpdatedEvent {
  type: "conversation.updated";
  conversation_id: string;
  title: string;
  updated_at: string;
}

export interface RunCompletedEvent {
  type: "run.completed";
  run_id: string;
  conversation_id: string;
  finish_reason: "stop" | "aborted" | (string & {});
  usage?: Usage;
  assistant_message_id?: string;
}

export interface RunErrorEvent {
  type: "run.error";
  run_id: string;
  code: string;
  message: string;
  retryable?: boolean;
}

export type SSEEvent =
  | RunStartedEvent
  | ReasoningStartEvent
  | ReasoningDeltaEvent
  | ReasoningEndEvent
  | TextStartEvent
  | TextDeltaEvent
  | TextEndEvent
  | ToolStartEvent
  | ToolUpdateEvent
  | ToolEndEvent
  | ConversationUpdatedEvent
  | RunCompletedEvent
  | RunErrorEvent;
