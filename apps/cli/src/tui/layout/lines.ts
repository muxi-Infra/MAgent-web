import { truncateToWidth, visibleWidth } from "@mariozechner/pi-tui";

/**
 * Truncates (with ellipsis) or right-pads a string containing ANSI codes / CJK wide chars
 * to an exact visible column width.
 */
export function fitWidth(text: string, width: number, ellipsis = "…"): string {
  if (width <= 0) return "";
  return truncateToWidth(text, width, ellipsis, true);
}

/**
 * Builds a single horizontal line with left-aligned and right-aligned segments
 * fitting cleanly inside `width` columns.
 */
export function alignLeftRight(
  left: string,
  right: string,
  width: number,
  minGap = 1,
): string {
  if (width <= 0) return "";
  const rightW = visibleWidth(right);
  if (rightW >= width) {
    return fitWidth(right, width);
  }
  const maxLeft = Math.max(0, width - rightW - minGap);
  const clippedLeft = truncateToWidth(left, maxLeft, "…", false);
  const leftW = visibleWidth(clippedLeft);
  const gap = Math.max(0, width - leftW - rightW);
  return `${clippedLeft}${" ".repeat(gap)}${right}`;
}

/**
 * Pads or slices a line array to an exact row count.
 */
export function fitLinesToHeight(
  lines: string[],
  height: number,
  width: number,
): string[] {
  if (height <= 0) return [];
  const blank = " ".repeat(Math.max(0, width));
  const out: string[] = [];
  for (let i = 0; i < height; i++) {
    if (i < lines.length) {
      out.push(fitWidth(lines[i], width));
    } else {
      out.push(blank);
    }
  }
  return out;
}

/**
 * Draws a rounded Unicode box around content lines for overlays / modals.
 */
export function renderBoxedPanel(options: {
  title: string;
  bodyLines: string[];
  width: number;
  borderColor: (s: string) => string;
  titleColor?: (s: string) => string;
  footerHint?: string;
}): string[] {
  const width = Math.max(12, options.width);
  const innerWidth = Math.max(1, width - 4);
  const b = options.borderColor;
  const titleText = options.titleColor
    ? options.titleColor(` ${options.title} `)
    : ` ${options.title} `;
  const titleW = visibleWidth(titleText);
  const topFill = Math.max(0, width - 2 - titleW);
  const topLeft = Math.min(2, topFill);
  const topRight = Math.max(0, topFill - topLeft);

  const lines: string[] = [];
  lines.push(
    b(`╭${"─".repeat(topLeft)}`) + titleText + b(`${"─".repeat(topRight)}╮`),
  );

  for (const raw of options.bodyLines) {
    const fitted = fitWidth(raw, innerWidth);
    lines.push(`${b("│")} ${fitted} ${b("│")}`);
  }

  if (options.footerHint) {
    lines.push(`${b("├")}${b("─".repeat(width - 2))}${b("┤")}`);
    lines.push(`${b("│")} ${fitWidth(options.footerHint, innerWidth)} ${b("│")}`);
  }

  lines.push(b(`╰${"─".repeat(width - 2)}╯`));
  return lines;
}

export function formatShortTime(iso: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function formatTokenUsage(inputTokens: number, outputTokens: number): string {
  return `${inputTokens} in / ${outputTokens} out tokens`;
}
