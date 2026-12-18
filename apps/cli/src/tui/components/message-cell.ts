import type { Message } from "@muxi/agent-client/vanilla";
import { fitWidth } from "../layout/lines.js";
import type { CliTheme } from "../theme.js";
import { renderMarkdownLines, wrapAnsiCjk } from "./markdown-renderer.js";
import { renderReasoningPart } from "./reasoning-cell.js";
import { renderToolPart } from "./tool-cell.js";

export interface RenderMessageOptions {
  message: Message;
  width: number;
  showReasoning: boolean;
  showToolDetails: boolean;
  spinnerFrame: string;
  modelLabel?: string;
  theme: CliTheme;
}

/**
 * Claude-Code-inspired quiet message formatting:
 * - User turns: subtle dark full-width band starting with `❯ `
 * - Assistant turns: direct, uncluttered 2-space indented Markdown without verbose banners
 */
export function renderMessageLines(options: RenderMessageOptions): string[] {
  const {
    message,
    width,
    showReasoning,
    showToolDetails,
    spinnerFrame,
    theme,
  } = options;

  const safeWidth = Math.max(12, width);
  const lines: string[] = [];

  if (message.role === "user") {
    const rawText = message.parts
      .filter((p) => p.type === "text")
      .map((p) => p.text)
      .join("\n")
      .trim();
    const wrapped = wrapAnsiCjk(rawText, Math.max(8, safeWidth - 4));
    wrapped.forEach((row, idx) => {
      const prefix = idx === 0 ? "❯ " : "  ";
      lines.push(theme.userPromptBg(fitWidth(` ${prefix}${row}`, safeWidth)));
    });
    lines.push("");
    return lines;
  }

  const contentWidth = Math.max(10, safeWidth - 2);
  let hasRenderedPart = false;

  for (const part of message.parts) {
    if (part.type === "reasoning") {
      const partLines = renderReasoningPart({
        part,
        width: contentWidth,
        expanded: showReasoning,
        isStreaming: message.status === "streaming",
        spinnerFrame,
        theme,
      });
      if (hasRenderedPart && partLines.length > 0) lines.push("");
      for (const row of partLines) {
        lines.push(`  ${row}`);
      }
      hasRenderedPart = true;
    } else if (part.type === "text") {
      if (!part.text && message.status === "streaming") continue;
      if (hasRenderedPart) lines.push("");
      const rendered = renderMarkdownLines(part.text, contentWidth, theme);
      for (const row of rendered) {
        lines.push(`  ${row}`);
      }
      hasRenderedPart = true;
    } else if (part.type === "tool") {
      const partLines = renderToolPart({
        part,
        width: contentWidth,
        expanded: showToolDetails,
        spinnerFrame,
        theme,
      });
      if (hasRenderedPart && partLines.length > 0) lines.push("");
      for (const row of partLines) {
        lines.push(`  ${row}`);
      }
      hasRenderedPart = true;
    } else if (part.type === "image") {
      if (hasRenderedPart) lines.push("");
      lines.push(`  ${theme.muted(`[图片: ${part.mime_type} · ${part.url}]`)}`);
      hasRenderedPart = true;
    }
  }

  if (!hasRenderedPart && message.status === "streaming") {
    lines.push(`  ${theme.dim(`${spinnerFrame} Thinking...`)}`);
  }

  if (message.status === "aborted") {
    lines.push(`  ${theme.warning("[Interrupted]")}`);
  } else if (message.status === "error") {
    const errText = message.error_message || "Request failed";
    lines.push(`  ${theme.error(`✗ ${errText}`)}`);
  }

  lines.push("");
  return lines;
}

export function extractAssistantCopyText(
  messages: Message[],
  mode: "all" | "code",
  extractCodeBlock: (markdown: string) => string | null,
): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg.role !== "assistant") continue;
    const text = msg.parts
      .filter((p) => p.type === "text")
      .map((p) => p.text)
      .join("\n\n")
      .trim();
    if (!text) continue;
    if (mode === "code") {
      return extractCodeBlock(text);
    }
    return text;
  }
  return null;
}
