import { wrapTextWithAnsi } from "@mariozechner/pi-tui";
import type { ToolPart } from "@muxi/agent-client/vanilla";
import type { CliTheme } from "../theme.js";

function stringifyCompact(value: unknown): string {
  if (value === undefined) return "";
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function renderToolPart(options: {
  part: ToolPart;
  width: number;
  expanded: boolean;
  spinnerFrame: string;
  theme: CliTheme;
}): string[] {
  const { part, width, expanded, spinnerFrame, theme } = options;
  const lines: string[] = [];

  let statusIcon = "✓";
  let statusColor = theme.success;
  if (part.state === "running") {
    statusIcon = spinnerFrame;
    statusColor = theme.warning;
  } else if (part.state === "error") {
    statusIcon = "✗";
    statusColor = theme.error;
  }

  const duration =
    typeof part.duration_ms === "number" ? ` (${part.duration_ms}ms)` : "";
  const toggleHint = expanded ? "Ctrl+T 折叠" : "Ctrl+T 详情";
  lines.push(
    `${statusColor(`${statusIcon} 工具: ${part.name}`)}${theme.dim(`${duration} · ${toggleHint}`)}`,
  );

  if (part.state === "running" && part.progress_text) {
    const wrapped = wrapTextWithAnsi(part.progress_text, Math.max(8, width - 2));
    for (const row of wrapped) {
      lines.push(`${theme.border("│")} ${theme.muted(row)}`);
    }
  }

  if (!expanded) {
    if (part.state === "error" && part.error) {
      lines.push(`${theme.border("│")} ${theme.error(part.error)}`);
    }
    return lines;
  }

  const bodyWidth = Math.max(8, width - 2);
  if (part.input !== undefined) {
    lines.push(`${theme.border("│")} ${theme.dim("input:")}`);
    for (const row of wrapTextWithAnsi(stringifyCompact(part.input), bodyWidth)) {
      lines.push(`${theme.border("│")} ${theme.muted(row)}`);
    }
  }
  if (part.output !== undefined) {
    lines.push(`${theme.border("│")} ${theme.dim("output:")}`);
    for (const row of wrapTextWithAnsi(stringifyCompact(part.output), bodyWidth)) {
      lines.push(`${theme.border("│")} ${theme.muted(row)}`);
    }
  }
  if (part.error) {
    lines.push(`${theme.border("│")} ${theme.error(`error: ${part.error}`)}`);
  }

  return lines;
}
