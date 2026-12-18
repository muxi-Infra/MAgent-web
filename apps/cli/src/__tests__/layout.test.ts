import type { Message } from "@muxi/agent-client/vanilla";
import { describe, expect, it } from "vitest";
import { extractLastCodeBlock } from "../runtime/clipboard.js";
import { parseSlashCommand } from "../tui/commands/registry.js";
import { renderMarkdownLines } from "../tui/components/markdown-renderer.js";
import { TranscriptViewport } from "../tui/components/transcript-viewport.js";
import { parseMouseEvent } from "../tui/mouse.js";
import { createDefaultTheme } from "../tui/theme.js";

describe("TranscriptViewport HistoryCell cache, sticky prompt & jump pill", () => {
  it("caches finalized messages and shows clickable Jump to bottom pill when scrolled up", () => {
    const theme = createDefaultTheme();
    const viewport = new TranscriptViewport(theme);
    const messages: Message[] = Array.from({ length: 12 }, (_, idx) => ({
      id: `m_${idx}`,
      parent_id: idx > 0 ? `m_${idx - 1}` : "",
      role: idx % 2 === 0 ? "user" : "assistant",
      status: "completed",
      parts: [
        {
          id: `p_${idx}`,
          type: "text",
          text: `消息 #${idx}\n第二行内容用于测试虚拟滚动窗口高度`,
        },
      ],
      created_at: "2026-12-18T08:00:00Z",
    }));

    const frame1 = viewport.render({
      conversationTitle: "滚动测试",
      messages,
      profile: undefined,
      isStreaming: false,
      loadingMessages: false,
      showReasoning: false,
      showToolDetails: false,
      lastError: null,
      toastMessage: null,
      width: 90,
      height: 14,
    });

    expect(frame1).toHaveLength(14);
    expect(viewport.getCacheSize()).toBe(12);
    expect(viewport.isStickingToBottom()).toBe(true);
    expect(viewport.getScrollOffset()).toBeGreaterThan(0);
    expect(viewport.getJumpButtonBounds()).toBeNull();

    viewport.scrollUp(6);
    expect(viewport.isStickingToBottom()).toBe(false);
    const scrolledFrame = viewport.render({
      conversationTitle: "滚动测试",
      messages,
      profile: undefined,
      isStreaming: false,
      loadingMessages: false,
      showReasoning: false,
      showToolDetails: false,
      lastError: null,
      toastMessage: null,
      width: 90,
      height: 14,
    });
    expect(scrolledFrame.join("\n")).toContain("Jump to bottom (click)");
    expect(viewport.getJumpButtonBounds()).not.toBeNull();

    viewport.scrollToBottom();
    expect(viewport.isStickingToBottom()).toBe(true);
  });
});

describe("Slash commands & code block extraction", () => {
  it("parses slash commands and extracts the last fenced code block", () => {
    expect(parseSlashCommand("/rename Go 并发笔记")).toEqual({
      name: "rename",
      args: "Go 并发笔记",
    });
    expect(parseSlashCommand("普通文本")).toBeNull();

    const md = [
      "第一段:",
      "```go",
      "fmt.Println(1)",
      "```",
      "第二段:",
      "```ts",
      "const x = 42;",
      "```",
    ].join("\n");
    expect(extractLastCodeBlock(md)).toBe("const x = 42;");
  });
});

describe("CJK Markdown renderer & SGR mouse parser", () => {
  it("renders Chinese bold next to quotes, boxed code blocks, unclosed streaming fences, and tables without raw markers", () => {
    const theme = createDefaultTheme();
    const md = [
      "# Go 的 `context` 通俗解释",
      "",
      '把 `context` 想象成**"任务的总开关 + 随身的便签本"**：',
      "",
      "## 代码示例",
      "",
      "```go",
      'ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)',
      "defer cancel()",
      "```",
      "",
      "| 概念 | 说明 |",
      "|---|---|",
      "| WithCancel | 主动取消 |",
    ].join("\n");

    const lines = renderMarkdownLines(md, 76, theme);
    const joined = lines.join("\n");
    expect(joined).not.toContain("**");
    expect(joined).not.toContain("```");
    expect(joined).toContain("╭─");
    expect(joined).toContain("┌");

    const streamingLines = renderMarkdownLines("```ts\nconst x = 1;", 60, theme);
    const streamingJoined = streamingLines.join("\n");
    expect(streamingJoined).not.toContain("```");
    expect(streamingJoined).toContain("╭─");
    expect(streamingJoined).toContain("const");
  });

  it("parses SGR mouse wheel and click events cleanly", () => {
    expect(parseMouseEvent("\x1b[<64;80;15M")).toMatchObject({
      kind: "wheel_up",
      col: 80,
      row: 15,
    });
    expect(parseMouseEvent("\x1b[<65;80;15M")).toMatchObject({
      kind: "wheel_down",
      col: 80,
      row: 15,
    });
    expect(parseMouseEvent("\x1b[<0;10;5M")).toMatchObject({
      kind: "left_press",
      col: 10,
      row: 5,
    });
    expect(parseMouseEvent("hello")).toBeNull();
  });
});
