import { visibleWidth } from "@mariozechner/pi-tui";
import chalk from "chalk";
import { Marked, type Token, type Tokens } from "marked";
import { fitWidth } from "../layout/lines.js";
import type { CliTheme } from "../theme.js";

const markedInstance = new Marked({
  gfm: true,
  breaks: false,
});

const graphemeSegmenter = new Intl.Segmenter(undefined, {
  granularity: "grapheme",
});

// eslint-disable-next-line no-control-regex
const ANSI_TOKEN_RE = /\x1b\[[0-9;]*m|\x1b\]8;;[^\x07]*\x07/g;

function isBreakableCjk(ch: string): boolean {
  const cp = ch.codePointAt(0) ?? 0;
  return (
    (cp >= 0x4e00 && cp <= 0x9fff) || // CJK Unified Ideographs
    (cp >= 0x3400 && cp <= 0x4dbf) || // CJK Ext A
    (cp >= 0x3000 && cp <= 0x303f) || // CJK Punctuation
    (cp >= 0xff00 && cp <= 0xffef) || // Fullwidth Forms
    (cp >= 0x3040 && cp <= 0x30ff) // Hiragana / Katakana
  );
}

/**
 * Wraps ANSI-styled text cleanly to `maxWidth` terminal columns.
 * Unlike word-only wrappers that leave orphan English words before long CJK
 * clauses, this breaks naturally at spaces OR CJK character boundaries while
 * preserving active ANSI SGR codes across line breaks.
 */
export function wrapAnsiCjk(text: string, maxWidth: number): string[] {
  const width = Math.max(4, maxWidth);
  const inputLines = text.split("\n");
  const result: string[] = [];

  for (const rawLine of inputLines) {
    if (visibleWidth(rawLine) <= width) {
      result.push(rawLine);
      continue;
    }

    // Tokenize into ANSI escapes and visible grapheme clusters
    const tokens: Array<{ kind: "ansi" | "char"; value: string; w: number }> = [];
    let lastIdx = 0;
    ANSI_TOKEN_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = ANSI_TOKEN_RE.exec(rawLine)) !== null) {
      if (match.index > lastIdx) {
        const plain = rawLine.slice(lastIdx, match.index);
        for (const seg of graphemeSegmenter.segment(plain)) {
          tokens.push({
            kind: "char",
            value: seg.segment,
            w: visibleWidth(seg.segment),
          });
        }
      }
      tokens.push({ kind: "ansi", value: match[0], w: 0 });
      lastIdx = match.index + match[0].length;
    }
    if (lastIdx < rawLine.length) {
      const plain = rawLine.slice(lastIdx);
      for (const seg of graphemeSegmenter.segment(plain)) {
        tokens.push({
          kind: "char",
          value: seg.segment,
          w: visibleWidth(seg.segment),
        });
      }
    }

    let current = "";
    let currentWidth = 0;
    let activeSgr: string[] = [];

    const pushActiveStyle = (code: string) => {
      if (code === "\x1b[0m" || code === "\x1b[m") {
        activeSgr = [];
      } else if (code.startsWith("\x1b[")) {
        activeSgr.push(code);
      }
    };

    const flushLine = () => {
      const suffix = activeSgr.length > 0 ? "\x1b[0m" : "";
      result.push(current + suffix);
      current = activeSgr.join("");
      currentWidth = 0;
    };

    let i = 0;
    while (i < tokens.length) {
      const tok = tokens[i];
      if (tok.kind === "ansi") {
        current += tok.value;
        pushActiveStyle(tok.value);
        i++;
        continue;
      }

      // Group ASCII word characters together if the word fits on a single line
      if (
        tok.value !== " " &&
        !isBreakableCjk(tok.value) &&
        tok.w === 1 &&
        /[A-Za-z0-9_./:-]/.test(tok.value)
      ) {
        let j = i;
        let wordWidth = 0;
        let wordStr = "";
        const wordSgr: string[] = [];
        while (j < tokens.length) {
          const t = tokens[j];
          if (t.kind === "ansi") {
            wordStr += t.value;
            wordSgr.push(t.value);
            j++;
          } else if (
            t.value !== " " &&
            !isBreakableCjk(t.value) &&
            t.w === 1 &&
            /[A-Za-z0-9_./:-]/.test(t.value)
          ) {
            wordStr += t.value;
            wordWidth += t.w;
            j++;
          } else {
            break;
          }
        }

        if (wordWidth <= width) {
          if (currentWidth > 0 && currentWidth + wordWidth > width) {
            flushLine();
          }
          current += wordStr;
          currentWidth += wordWidth;
          for (const s of wordSgr) pushActiveStyle(s);
          i = j;
          continue;
        }
      }

      if (currentWidth + tok.w > width && currentWidth > 0) {
        flushLine();
        // Skip leading space on wrapped line
        if (tok.value === " ") {
          i++;
          continue;
        }
      }

      current += tok.value;
      currentWidth += tok.w;
      i++;
    }

    if (currentWidth > 0 || result.length === 0) {
      const suffix = activeSgr.length > 0 ? "\x1b[0m" : "";
      result.push(current + suffix);
    }
  }

  return result;
}

/**
 * Fixes CommonMark CJK punctuation flanking issues so bold spans like
 * `把 context 想象成**"任务的总开关"**：` parse cleanly instead of leaving
 * raw `**` on screen, and auto-closes an unfinished code fence while streaming.
 */
export function preprocessCjkMarkdown(raw: string): string {
  const normalized = raw.replace(/\r\n/g, "\n").replace(/\t/g, "  ");
  const lines = normalized.split("\n");
  const out: string[] = [];
  let inFence = false;
  let fenceChar = "`";
  let fenceLen = 3;

  for (const line of lines) {
    const fenceMatch = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
      } else if (
        marker[0] === fenceChar &&
        marker.length >= fenceLen &&
        fenceMatch[2].trim() === ""
      ) {
        inFence = false;
      }
      out.push(line);
      continue;
    }

    if (inFence) {
      out.push(line);
      continue;
    }

    out.push(fixCjkEmphasisInLine(line));
  }

  // During live streaming, auto-close an open code fence so the block already
  // renders in its styled code frame rather than showing raw ``` markers.
  if (inFence) {
    out.push(fenceChar.repeat(fenceLen));
  }

  return out.join("\n");
}

function fixCjkEmphasisInLine(line: string): string {
  // Split around inline code spans so we never touch code content
  const segments = line.split(/(`+[^`]*`+)/g);
  return segments
    .map((seg, idx) => {
      if (idx % 2 === 1) return seg;
      // Add spaces around **...** when adjacent to punctuation/quotes that
      // violate CommonMark's strict flanking rules in CJK prose.
      return seg.replace(
        /\*\*([^\n*]+?)\*\*/g,
        (match, inner: string, offset: number, full: string) => {
          const prev = offset > 0 ? full[offset - 1] : "";
          const next =
            offset + match.length < full.length
              ? full[offset + match.length]
              : "";
          const innerStartsPunct =
            /^["'“”‘’（(【\[「『《<—–-]/.test(inner);
          const innerEndsPunct =
            /["'“”‘’）)】\]」』》>—–-。，、；：！？]$/.test(inner);
          const needBefore =
            innerStartsPunct && prev !== "" && !/\s/.test(prev);
          const needAfter = innerEndsPunct && next !== "" && !/\s/.test(next);
          if (!needBefore && !needAfter) return match;
          return `${needBefore ? " " : ""}**${inner}**${needAfter ? " " : ""}`;
        },
      );
    })
    .join("");
}

const CODE_KEYWORDS = new Set([
  "func",
  "package",
  "import",
  "return",
  "defer",
  "go",
  "select",
  "case",
  "default",
  "switch",
  "if",
  "else",
  "for",
  "range",
  "type",
  "struct",
  "interface",
  "chan",
  "map",
  "const",
  "var",
  "let",
  "function",
  "async",
  "await",
  "class",
  "extends",
  "export",
  "from",
  "new",
  "try",
  "catch",
  "finally",
  "throw",
  "def",
  "elif",
  "with",
  "as",
  "in",
  "not",
  "and",
  "or",
  "true",
  "false",
  "nil",
  "null",
  "undefined",
  "None",
  "True",
  "False",
  "pub",
  "fn",
  "impl",
  "match",
  "mut",
  "use",
  "SELECT",
  "FROM",
  "WHERE",
  "INSERT",
  "UPDATE",
  "DELETE",
  "JOIN",
]);

function highlightCodeLine(line: string, lang?: string): string {
  const lowerLang = (lang ?? "").toLowerCase();
  if (lowerLang === "text" || lowerLang === "txt" || lowerLang === "plain") {
    return chalk.white(line);
  }

  // Whole-line or trailing comments
  const commentMatch = /^(\s*)(\/\/.*|#.*)$/.exec(line);
  if (commentMatch) {
    return `${commentMatch[1]}${chalk.gray.italic(commentMatch[2])}`;
  }

  // Tokenize strings, inline comments, numbers, and keywords cleanly
  const tokenRe =
    /(\/\/.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;

  let out = "";
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(line)) !== null) {
    if (m.index > last) {
      out += chalk.white(line.slice(last, m.index));
    }
    const tok = m[0];
    if (tok.startsWith("//")) {
      out += chalk.gray.italic(tok);
    } else if (tok.startsWith('"') || tok.startsWith("'") || tok.startsWith("`")) {
      out += chalk.green(tok);
    } else if (/^\d/.test(tok)) {
      out += chalk.yellow(tok);
    } else if (CODE_KEYWORDS.has(tok)) {
      out += chalk.magentaBright(tok);
    } else {
      out += chalk.white(tok);
    }
    last = m.index + tok.length;
  }
  if (last < line.length) {
    out += chalk.white(line.slice(last));
  }
  return out;
}

function renderInlineTokens(
  tokens: Token[] | undefined,
  theme: CliTheme,
  baseStyle?: (s: string) => string,
): string {
  if (!tokens || tokens.length === 0) return "";
  const styleText = baseStyle ?? ((s: string) => s);
  let out = "";

  for (const tok of tokens) {
    switch (tok.type) {
      case "text": {
        const t = tok as Tokens.Text;
        if (t.tokens && t.tokens.length > 0) {
          out += renderInlineTokens(t.tokens, theme, baseStyle);
        } else {
          out += styleText(t.text);
        }
        break;
      }
      case "strong": {
        const t = tok as Tokens.Strong;
        out += renderInlineTokens(t.tokens, theme, (s) =>
          chalk.bold.whiteBright(s),
        );
        break;
      }
      case "em": {
        const t = tok as Tokens.Em;
        out += renderInlineTokens(t.tokens, theme, (s) => chalk.italic(s));
        break;
      }
      case "del": {
        const t = tok as Tokens.Del;
        out += renderInlineTokens(t.tokens, theme, (s) =>
          chalk.dim.strikethrough(s),
        );
        break;
      }
      case "codespan": {
        const t = tok as Tokens.Codespan;
        out += theme.inlineCode(t.text);
        break;
      }
      case "link": {
        const t = tok as Tokens.Link;
        const label = renderInlineTokens(t.tokens, theme, (s) =>
          theme.markdown.link(s),
        );
        if (t.href && t.href !== t.text) {
          out += `${label} ${theme.markdown.linkUrl(`(${t.href})`)}`;
        } else {
          out += label;
        }
        break;
      }
      case "image": {
        const t = tok as Tokens.Image;
        out += theme.muted(`[图片: ${t.text || t.href}]`);
        break;
      }
      case "br":
        out += "\n";
        break;
      case "escape": {
        const t = tok as Tokens.Escape;
        out += styleText(t.text);
        break;
      }
      default: {
        const raw = "text" in tok && typeof tok.text === "string"
          ? tok.text
          : tok.raw;
        out += styleText(raw);
      }
    }
  }

  return out;
}

function renderCodeBlock(
  token: Tokens.Code,
  width: number,
  theme: CliTheme,
): string[] {
  const safeWidth = Math.max(16, width);
  const lang = (token.lang ?? "").trim();
  const label = lang ? ` ${lang} ` : " code ";
  const topFill = Math.max(2, safeWidth - visibleWidth(label) - 3);
  const b = theme.border;

  const lines: string[] = [];
  lines.push(
    `${b("╭─")}${theme.accentBold(label)}${b("─".repeat(topFill))}`,
  );

  const codeWidth = Math.max(8, safeWidth - 2);
  const rawCodeLines = token.text.split("\n");
  for (const rawLine of rawCodeLines) {
    const highlighted = highlightCodeLine(rawLine, lang);
    const wrapped = wrapAnsiCjk(highlighted, codeWidth);
    if (wrapped.length === 0) {
      lines.push(`${b("│")} `);
    } else {
      for (const row of wrapped) {
        lines.push(`${b("│")} ${row}`);
      }
    }
  }

  lines.push(b(`╰${"─".repeat(Math.max(4, safeWidth - 1))}`));
  return lines;
}

function renderTable(
  token: Tokens.Table,
  width: number,
  theme: CliTheme,
): string[] {
  const colCount = Math.max(
    token.header.length,
    ...token.rows.map((r) => r.length),
  );
  if (colCount === 0) return [];

  const headerCells = Array.from({ length: colCount }, (_, i) =>
    renderInlineTokens(token.header[i]?.tokens, theme, (s) =>
      chalk.bold.whiteBright(s),
    ),
  );
  const bodyRows = token.rows.map((row) =>
    Array.from({ length: colCount }, (_, i) =>
      renderInlineTokens(row[i]?.tokens, theme),
    ),
  );

  // Measure natural width of each column
  const naturalWidths = Array.from({ length: colCount }, (_, c) => {
    let maxW = Math.max(4, visibleWidth(headerCells[c] ?? ""));
    for (const row of bodyRows) {
      maxW = Math.max(maxW, visibleWidth(row[c] ?? ""));
    }
    return maxW;
  });

  // Total frame overhead: "│ " + (colCount - 1) * " │ " + " │" = 3 * colCount + 1
  const overhead = 3 * colCount + 1;
  const available = Math.max(colCount * 4, width - overhead);
  const sumNatural = naturalWidths.reduce((a, b) => a + b, 0);

  let colWidths: number[];
  if (sumNatural <= available) {
    colWidths = naturalWidths;
  } else {
    const minCol = Math.max(4, Math.floor(available / colCount / 2));
    colWidths = naturalWidths.map((w) =>
      Math.max(minCol, Math.floor((w / sumNatural) * available)),
    );
    // Rebalance any rounding slack or overflow
    let currentSum = colWidths.reduce((a, b) => a + b, 0);
    while (currentSum > available) {
      let widestIdx = 0;
      for (let i = 1; i < colWidths.length; i++) {
        if (colWidths[i] > colWidths[widestIdx]) widestIdx = i;
      }
      if (colWidths[widestIdx] <= 4) break;
      colWidths[widestIdx]--;
      currentSum--;
    }
    while (currentSum < available) {
      let deficitIdx = 0;
      let maxDeficit = -Infinity;
      for (let i = 0; i < colWidths.length; i++) {
        const deficit = naturalWidths[i] - colWidths[i];
        if (deficit > maxDeficit) {
          maxDeficit = deficit;
          deficitIdx = i;
        }
      }
      colWidths[deficitIdx]++;
      currentSum++;
    }
  }

  const b = theme.border;
  const topBorder = b(`┌${colWidths.map((w) => "─".repeat(w + 2)).join("┬")}┐`);
  const midBorder = b(`├${colWidths.map((w) => "─".repeat(w + 2)).join("┼")}┤`);
  const botBorder = b(`└${colWidths.map((w) => "─".repeat(w + 2)).join("┴")}┘`);

  const renderRow = (cells: string[], center = false): string[] => {
    const wrappedCols = cells.map((cell, idx) => {
      const wrapped = wrapAnsiCjk(cell, colWidths[idx]);
      return wrapped.length > 0 ? wrapped : [""];
    });
    const rowHeight = Math.max(...wrappedCols.map((c) => c.length));
    const rows: string[] = [];
    for (let r = 0; r < rowHeight; r++) {
      const parts = wrappedCols.map((col, idx) => {
        const cellLine = col[r] ?? "";
        if (center) {
          const w = visibleWidth(cellLine);
          if (w < colWidths[idx]) {
            const leftPad = Math.floor((colWidths[idx] - w) / 2);
            const rightPad = colWidths[idx] - w - leftPad;
            return `${" ".repeat(leftPad)}${cellLine}${" ".repeat(rightPad)}`;
          }
        }
        return fitWidth(cellLine, colWidths[idx]);
      });
      rows.push(`${b("│")} ${parts.join(` ${b("│")} `)} ${b("│")}`);
    }
    return rows;
  };

  const out: string[] = [topBorder, ...renderRow(headerCells, true), midBorder];
  bodyRows.forEach((row, idx) => {
    out.push(...renderRow(row));
    if (idx < bodyRows.length - 1) {
      out.push(midBorder);
    }
  });
  out.push(botBorder);
  return out;
}

function renderList(
  token: Tokens.List,
  width: number,
  depth: number,
  theme: CliTheme,
): string[] {
  const lines: string[] = [];
  const indent = "  ".repeat(depth);
  const startNum = typeof token.start === "number" ? token.start : 1;

  token.items.forEach((item, idx) => {
    const markerRaw = token.ordered ? `${startNum + idx}. ` : "- ";
    const marker = theme.muted(markerRaw);
    const markerWidth = visibleWidth(markerRaw);
    const bodyWidth = Math.max(8, width - indent.length - markerWidth);
    const contIndent = `${indent}${" ".repeat(markerWidth)}`;

    const subTokens = item.tokens ?? [];
    let firstBlock = true;

    for (const sub of subTokens) {
      if (sub.type === "list") {
        lines.push(...renderList(sub as Tokens.List, width, depth + 1, theme));
        firstBlock = false;
        continue;
      }

      let renderedSub: string[];
      if (sub.type === "text") {
        const t = sub as Tokens.Text;
        const inline = renderInlineTokens(
          t.tokens && t.tokens.length > 0 ? t.tokens : [t],
          theme,
        );
        renderedSub = wrapAnsiCjk(inline, bodyWidth);
      } else if (sub.type === "paragraph") {
        const p = sub as Tokens.Paragraph;
        const inline = renderInlineTokens(p.tokens, theme);
        renderedSub = wrapAnsiCjk(inline, bodyWidth);
      } else {
        renderedSub = renderBlockTokens([sub], bodyWidth, theme);
      }

      renderedSub.forEach((row, rIdx) => {
        if (firstBlock && rIdx === 0) {
          lines.push(`${indent}${marker}${row}`);
        } else {
          lines.push(`${contIndent}${row}`);
        }
      });
      firstBlock = false;
    }
  });

  return lines;
}

function renderBlockTokens(
  tokens: Token[],
  width: number,
  theme: CliTheme,
): string[] {
  const safeWidth = Math.max(12, width);
  const lines: string[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const next = tokens[i + 1];

    switch (tok.type) {
      case "heading": {
        const h = tok as Tokens.Heading;
        const text = renderInlineTokens(h.tokens, theme, (s) =>
          chalk.whiteBright.bold(s),
        );
        for (const row of wrapAnsiCjk(text, safeWidth)) {
          lines.push(row);
        }
        if (next && next.type !== "space") lines.push("");
        break;
      }

      case "paragraph": {
        const p = tok as Tokens.Paragraph;
        const inline = renderInlineTokens(p.tokens, theme);
        lines.push(...wrapAnsiCjk(inline, safeWidth));
        if (next && next.type !== "space") lines.push("");
        break;
      }

      case "code": {
        const c = tok as Tokens.Code;
        lines.push(...renderCodeBlock(c, safeWidth, theme));
        if (next && next.type !== "space") lines.push("");
        break;
      }

      case "blockquote": {
        const q = tok as Tokens.Blockquote;
        const inner = renderBlockTokens(
          q.tokens ?? [],
          Math.max(8, safeWidth - 2),
          theme,
        );
        while (inner.length > 0 && inner[inner.length - 1] === "") {
          inner.pop();
        }
        for (const row of inner) {
          lines.push(`${theme.accent("┃")} ${chalk.gray.italic(row)}`);
        }
        if (next && next.type !== "space") lines.push("");
        break;
      }

      case "list": {
        const l = tok as Tokens.List;
        lines.push(...renderList(l, safeWidth, 0, theme));
        if (next && next.type !== "space") lines.push("");
        break;
      }

      case "table": {
        const t = tok as Tokens.Table;
        lines.push(...renderTable(t, safeWidth, theme));
        if (next && next.type !== "space") lines.push("");
        break;
      }

      case "hr": {
        lines.push(theme.border("─".repeat(safeWidth)));
        if (next && next.type !== "space") lines.push("");
        break;
      }

      case "space": {
        if (lines.length > 0 && lines[lines.length - 1] !== "") {
          lines.push("");
        }
        break;
      }

      case "html": {
        const raw = tok.raw.trim();
        if (raw) {
          lines.push(...wrapAnsiCjk(theme.muted(raw), safeWidth));
        }
        break;
      }

      default: {
        const text =
          "text" in tok && typeof tok.text === "string" ? tok.text : tok.raw;
        if (text.trim()) {
          lines.push(...wrapAnsiCjk(text, safeWidth));
        }
      }
    }
  }

  while (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  return lines;
}

/**
 * Renders full GFM Markdown (headings, boxed syntax-highlighted code blocks,
 * inline code badges, CJK-safe bold/italic, quotes, nested lists, tables)
 * into ANSI-styled terminal lines.
 */
export function renderMarkdownLines(
  rawText: string,
  width: number,
  theme: CliTheme,
): string[] {
  if (!rawText || !rawText.trim()) return [];
  const prepared = preprocessCjkMarkdown(rawText);
  const tokens = markedInstance.lexer(prepared);
  return renderBlockTokens(tokens, width, theme);
}
