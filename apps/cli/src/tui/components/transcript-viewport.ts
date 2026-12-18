import { visibleWidth } from "@mariozechner/pi-tui";
import type { Message, Profile } from "@muxi/agent-client/vanilla";
import { fitWidth } from "../layout/lines.js";
import type { CliTheme } from "../theme.js";
import { renderMessageLines } from "./message-cell.js";
import { renderWelcomeLines } from "./welcome-panel.js";

const MAX_CACHE_ENTRIES = 400;
const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

export interface JumpButtonBounds {
  /** 0-based row offset within the rendered TranscriptViewport output */
  localRow: number;
  /** 1-based start column */
  startCol: number;
  /** 1-based end column (inclusive) */
  endCol: number;
}

export interface TranscriptRenderInput {
  conversationTitle: string;
  messages: Message[];
  profile: Profile | undefined;
  isStreaming: boolean;
  loadingMessages: boolean;
  showReasoning: boolean;
  showToolDetails: boolean;
  lastError: string | null;
  toastMessage: string | null;
  width: number;
  height: number;
}

/**
 * Full-width Claude-Code-style virtualized transcript viewport:
 * - No heavy chrome or boxed headers
 * - Sticky top prompt bar (`❯ <user prompt>`) when scrolled past the prompt
 * - Centered clickable `Jump to bottom (click) ↓` pill when detached from bottom
 * - Immutable HistoryCell cache for O(1) streaming renders
 */
export class TranscriptViewport {
  private readonly theme: CliTheme;
  private readonly cellCache = new Map<string, string[]>();
  private scrollOffset = 0;
  private stickToBottom = true;
  private totalLines = 0;
  private lastViewportHeight = 10;
  private spinnerTick = 0;
  private jumpButtonBounds: JumpButtonBounds | null = null;

  constructor(theme: CliTheme) {
    this.theme = theme;
  }

  advanceSpinner(): void {
    this.spinnerTick = (this.spinnerTick + 1) % SPINNER_FRAMES.length;
  }

  clearCache(): void {
    this.cellCache.clear();
  }

  resetScroll(): void {
    this.scrollOffset = 0;
    this.stickToBottom = true;
  }

  isStickingToBottom(): boolean {
    return this.stickToBottom;
  }

  getScrollOffset(): number {
    return this.scrollOffset;
  }

  getTotalLines(): number {
    return this.totalLines;
  }

  getCacheSize(): number {
    return this.cellCache.size;
  }

  getJumpButtonBounds(): JumpButtonBounds | null {
    return this.jumpButtonBounds;
  }

  scrollUp(lines: number): void {
    const maxOffset = Math.max(0, this.totalLines - this.lastViewportHeight);
    if (this.stickToBottom) {
      this.scrollOffset = maxOffset;
    }
    if (maxOffset === 0) return;
    this.stickToBottom = false;
    this.scrollOffset = Math.max(0, this.scrollOffset - Math.max(1, lines));
  }

  scrollDown(lines: number): void {
    const maxOffset = Math.max(0, this.totalLines - this.lastViewportHeight);
    this.scrollOffset = Math.min(maxOffset, this.scrollOffset + Math.max(1, lines));
    if (this.scrollOffset >= maxOffset) {
      this.stickToBottom = true;
    }
  }

  scrollToTop(): void {
    this.stickToBottom = false;
    this.scrollOffset = 0;
  }

  scrollToBottom(): void {
    const maxOffset = Math.max(0, this.totalLines - this.lastViewportHeight);
    this.scrollOffset = maxOffset;
    this.stickToBottom = true;
  }

  pageUp(): void {
    this.scrollUp(Math.max(4, Math.floor(this.lastViewportHeight * 0.75)));
  }

  pageDown(): void {
    this.scrollDown(Math.max(4, Math.floor(this.lastViewportHeight * 0.75)));
  }

  render(input: TranscriptRenderInput): string[] {
    const {
      messages,
      profile,
      isStreaming,
      loadingMessages,
      showReasoning,
      showToolDetails,
      lastError,
      toastMessage,
      width,
      height,
    } = input;

    this.jumpButtonBounds = null;
    if (height <= 0 || width <= 0) return [];

    const spinnerFrame = SPINNER_FRAMES[this.spinnerTick] ?? "⠋";
    const bannerLines: string[] = [];
    if (lastError) {
      bannerLines.push(fitWidth(`  ${this.theme.error(`✗ ${lastError}`)}`, width));
    }
    if (toastMessage) {
      bannerLines.push(fitWidth(`  ${this.theme.muted(toastMessage)}`, width));
    }

    const contentWidth = Math.max(16, width - 2);
    let allBodyLines: string[];
    let userPromptSpans: Array<{ lineIndex: number; text: string }> = [];

    if (loadingMessages && messages.length === 0) {
      allBodyLines = [
        "",
        `  ${this.theme.muted(`${spinnerFrame} Loading conversation...`)}`,
      ];
    } else if (messages.length === 0) {
      allBodyLines = renderWelcomeLines({
        profile,
        width: contentWidth,
        theme: this.theme,
      });
    } else {
      const built = this.buildMessageLines({
        messages,
        width: contentWidth,
        showReasoning,
        showToolDetails,
        spinnerFrame,
        modelLabel: profile?.model,
      });
      allBodyLines = built.lines;
      userPromptSpans = built.userPrompts;
    }

    this.totalLines = allBodyLines.length;

    const baseHeight = Math.max(1, height - bannerLines.length);
    const willOverflow = this.totalLines > baseHeight;
    const showJumpPill = !this.stickToBottom && willOverflow && baseHeight >= 4;

    // Show a sticky 1-line user prompt at the very top when the prompt itself scrolled out of view
    const prelimBodyHeight = showJumpPill ? baseHeight - 1 : baseHeight;
    const prelimOffset = this.stickToBottom
      ? Math.max(0, this.totalLines - prelimBodyHeight)
      : Math.min(this.scrollOffset, Math.max(0, this.totalLines - prelimBodyHeight));

    let stickyPrompt: string | null = null;
    if (prelimOffset > 0 && userPromptSpans.length > 0 && prelimBodyHeight >= 5) {
      for (let i = userPromptSpans.length - 1; i >= 0; i--) {
        if (userPromptSpans[i].lineIndex < prelimOffset) {
          stickyPrompt = userPromptSpans[i].text;
          break;
        }
      }
    }

    const topLines: string[] = [];
    if (stickyPrompt !== null) {
      topLines.push(
        this.theme.userPromptBg(fitWidth(` ❯ ${stickyPrompt}`, width)),
      );
    }

    const bodyHeight = Math.max(
      1,
      height - topLines.length - (showJumpPill ? 1 : 0) - bannerLines.length,
    );
    this.lastViewportHeight = bodyHeight;

    const maxOffset = Math.max(0, this.totalLines - bodyHeight);
    if (this.stickToBottom) {
      this.scrollOffset = maxOffset;
    } else {
      this.scrollOffset = Math.min(this.scrollOffset, maxOffset);
    }

    const scrollable = maxOffset > 0;
    const visibleSlice = allBodyLines.slice(
      this.scrollOffset,
      this.scrollOffset + bodyHeight,
    );

    const thumbSize = scrollable
      ? Math.max(1, Math.round((bodyHeight / this.totalLines) * bodyHeight))
      : 0;
    const thumbTop =
      scrollable && bodyHeight > thumbSize
        ? Math.round((this.scrollOffset / maxOffset) * (bodyHeight - thumbSize))
        : 0;

    const paddedBody: string[] = [];
    for (let i = 0; i < bodyHeight; i++) {
      const contentLine = fitWidth(visibleSlice[i] ?? "", contentWidth);
      if (scrollable) {
        const isThumb = i >= thumbTop && i < thumbTop + thumbSize;
        const barChar = isThumb
          ? this.theme.muted("█")
          : this.theme.border("│");
        paddedBody.push(`${contentLine} ${barChar}`);
      } else {
        paddedBody.push(fitWidth(contentLine, width));
      }
    }

    const bottomLines: string[] = [];
    if (showJumpPill) {
      const pillLabel = isStreaming
        ? " Jump to bottom · streaming (click) ↓ "
        : " Jump to bottom (click) ↓ ";
      const pillStyled = this.theme.jumpPillBg(pillLabel);
      const pillW = visibleWidth(pillLabel);
      const leftPad = Math.max(0, Math.floor((width - pillW) / 2));
      const rightPad = Math.max(0, width - leftPad - pillW);
      this.jumpButtonBounds = {
        localRow: topLines.length + paddedBody.length,
        startCol: leftPad + 1,
        endCol: leftPad + pillW,
      };
      bottomLines.push(`${" ".repeat(leftPad)}${pillStyled}${" ".repeat(rightPad)}`);
    }

    return [...topLines, ...paddedBody, ...bottomLines, ...bannerLines];
  }

  private buildMessageLines(options: {
    messages: Message[];
    width: number;
    showReasoning: boolean;
    showToolDetails: boolean;
    spinnerFrame: string;
    modelLabel?: string;
  }): { lines: string[]; userPrompts: Array<{ lineIndex: number; text: string }> } {
    const out: string[] = [];
    const userPrompts: Array<{ lineIndex: number; text: string }> = [];

    for (const msg of options.messages) {
      if (msg.role === "user") {
        const text = msg.parts
          .filter((p) => p.type === "text")
          .map((p) => p.text)
          .join(" ")
          .replace(/\s+/g, " ")
          .trim();
        if (text) {
          userPrompts.push({ lineIndex: out.length, text });
        }
      }

      if (msg.status === "streaming") {
        const rendered = renderMessageLines({
          message: msg,
          width: options.width,
          showReasoning: options.showReasoning,
          showToolDetails: options.showToolDetails,
          spinnerFrame: options.spinnerFrame,
          modelLabel: options.modelLabel,
          theme: this.theme,
        });
        out.push(...rendered);
        continue;
      }

      const cacheKey = [
        msg.id,
        options.width,
        msg.status,
        msg.parts.length,
        msg.usage?.output_tokens ?? 0,
        options.showReasoning ? 1 : 0,
        options.showToolDetails ? 1 : 0,
        options.modelLabel ?? "",
      ].join("|");

      let cached = this.cellCache.get(cacheKey);
      if (!cached) {
        cached = renderMessageLines({
          message: msg,
          width: options.width,
          showReasoning: options.showReasoning,
          showToolDetails: options.showToolDetails,
          spinnerFrame: options.spinnerFrame,
          modelLabel: options.modelLabel,
          theme: this.theme,
        });
        if (this.cellCache.size >= MAX_CACHE_ENTRIES) {
          const oldestKey = this.cellCache.keys().next().value;
          if (oldestKey !== undefined) {
            this.cellCache.delete(oldestKey);
          }
        }
        this.cellCache.set(cacheKey, cached);
      }
      out.push(...cached);
    }

    return { lines: out, userPrompts };
  }
}
