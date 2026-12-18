import type { Message } from "@muxi/agent-client/vanilla";
import { alignLeftRight, fitWidth } from "../layout/lines.js";
import type { CliTheme } from "../theme.js";

export type ConnectionStatus = "connecting" | "connected" | "disconnected";
export type FocusArea = "composer";

/**
 * Claude-Code-style compact 2-line bottom status block rendered underneath the composer:
 * Line 1: [model · profile] | host · user | conversation title | tokens
 * Line 2: minimal contextual shortcut / streaming indicator
 */
export function renderBottomStatus(options: {
  profileName: string;
  modelName: string;
  serverUrl: string;
  userLabel: string;
  conversationTitle: string;
  messages: Message[];
  connection: ConnectionStatus;
  isStreaming: boolean;
  showReasoning: boolean;
  width: number;
  theme: CliTheme;
}): string[] {
  const {
    profileName,
    modelName,
    serverUrl,
    userLabel,
    conversationTitle,
    messages,
    connection,
    isStreaming,
    showReasoning,
    width,
    theme,
  } = options;

  const host = serverUrl.replace(/^https?:\/\//, "");
  const modelSeg = modelName
    ? `[${modelName} · ${profileName}]`
    : `[${profileName}]`;

  let totalIn = 0;
  let totalOut = 0;
  for (const m of messages) {
    if (m.usage) {
      totalIn += m.usage.input_tokens;
      totalOut += m.usage.output_tokens;
    }
  }

  const segments: string[] = [
    theme.modelTag(modelSeg),
    theme.dim(`${host} · ${userLabel}`),
  ];
  if (conversationTitle) {
    segments.push(theme.muted(conversationTitle));
  }
  if (totalIn > 0 || totalOut > 0) {
    segments.push(theme.dim(`${totalIn}↑ ${totalOut}↓ tokens`));
  }

  const leftLine1 = ` ${segments.join(theme.border(" | "))}`;
  const rightLine1 =
    connection === "disconnected"
      ? theme.error("○ Disconnected ")
      : connection === "connecting"
        ? theme.warning("◐ Connecting ")
        : "";

  const line1 = rightLine1
    ? alignLeftRight(leftLine1, rightLine1, width)
    : fitWidth(leftLine1, width);

  const line2 = isStreaming
    ? fitWidth(
        ` ${theme.warning("● Generating...")} ${theme.dim("· Esc / Ctrl+C to stop · Ctrl+O reasoning · wheel/PgUp scroll")}`,
        width,
      )
    : fitWidth(
        ` ${theme.dim(`▸ /resume 会话 · /new 新对话 · /profile 切换 · Ctrl+O 思考(${showReasoning ? "开" : "关"}) · /help 帮助`)}`,
        width,
      );

  return [line1, line2];
}
