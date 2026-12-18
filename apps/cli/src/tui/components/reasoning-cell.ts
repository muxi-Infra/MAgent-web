import { wrapTextWithAnsi } from "@mariozechner/pi-tui";
import type { ReasoningPart } from "@muxi/agent-client/vanilla";
import type { CliTheme } from "../theme.js";

export function renderReasoningPart(options: {
  part: ReasoningPart;
  width: number;
  expanded: boolean;
  isStreaming: boolean;
  spinnerFrame: string;
  theme: CliTheme;
}): string[] {
  const { part, width, expanded, isStreaming, spinnerFrame, theme } = options;
  const text = part.text.trim();
  const charCount = text.length;

  const lines: string[] = [];
  if (isStreaming && !expanded) {
    const firstLine = text.split("\n").filter(Boolean).pop() ?? "";
    const header = `${spinnerFrame} 思考中 (${charCount} 字 · Ctrl+O 展开)`;
    lines.push(theme.reasoningHeader(header));
    if (firstLine) {
      const wrapped = wrapTextWithAnsi(firstLine, Math.max(8, width - 2));
      const preview = wrapped[wrapped.length - 1] ?? "";
      lines.push(theme.reasoningBody(`│ ${preview}`));
    }
    return lines;
  }

  const arrow = expanded ? "▾" : "▸";
  const statusHint = isStreaming
    ? `${spinnerFrame} 思考中 (${charCount} 字 · Ctrl+O 折叠)`
    : `${arrow} 思考过程 (${charCount} 字 · Ctrl+O ${expanded ? "折叠" : "展开"})`;
  lines.push(theme.reasoningHeader(statusHint));

  if (!expanded || !text) {
    return lines;
  }

  const bodyWidth = Math.max(8, width - 2);
  const wrapped = wrapTextWithAnsi(text, bodyWidth);
  for (const row of wrapped) {
    lines.push(`${theme.border("│")} ${theme.reasoningBody(row)}`);
  }
  return lines;
}
