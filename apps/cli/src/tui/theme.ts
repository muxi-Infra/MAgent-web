import type {
  EditorTheme,
  MarkdownTheme,
  SelectListTheme,
} from "@mariozechner/pi-tui";
import chalk from "chalk";

export interface CliTheme {
  accent: (text: string) => string;
  accentBold: (text: string) => string;
  brand: (text: string) => string;
  muted: (text: string) => string;
  dim: (text: string) => string;
  text: (text: string) => string;
  bold: (text: string) => string;
  success: (text: string) => string;
  warning: (text: string) => string;
  error: (text: string) => string;
  border: (text: string) => string;
  borderFocused: (text: string) => string;
  userPromptBg: (text: string) => string;
  userBadge: (text: string) => string;
  assistantBadge: (text: string) => string;
  reasoningHeader: (text: string) => string;
  reasoningBody: (text: string) => string;
  jumpPillBg: (text: string) => string;
  modelTag: (text: string) => string;
  inlineCode: (text: string) => string;
  markdown: MarkdownTheme;
  selectList: SelectListTheme;
  editor: EditorTheme;
}

export function createDefaultTheme(): CliTheme {
  const selectList: SelectListTheme = {
    selectedPrefix: (s) => chalk.hex("#93c5fd").bold(s),
    selectedText: (s) => chalk.whiteBright.bold(s),
    description: (s) => chalk.hex("#6b7280")(s),
    scrollInfo: (s) => chalk.hex("#6b7280")(s),
    noMatch: (s) => chalk.hex("#6b7280").italic(s),
  };

  const markdown: MarkdownTheme = {
    heading: (s) => chalk.whiteBright.bold(s),
    link: (s) => chalk.hex("#60a5fa").underline(s),
    linkUrl: (s) => chalk.hex("#6b7280")(s),
    code: (s) => chalk.hex("#93c5fd")(s),
    codeBlock: (s) => chalk.hex("#e5e7eb")(s),
    codeBlockBorder: (s) => chalk.hex("#4b5563")(s),
    quote: (s) => chalk.hex("#9ca3af").italic(s),
    quoteBorder: (s) => chalk.hex("#4b5563")(s),
    hr: (s) => chalk.hex("#374151")(s),
    listBullet: (s) => chalk.hex("#9ca3af")(s),
    bold: (s) => chalk.whiteBright.bold(s),
    italic: (s) => chalk.italic(s),
    strikethrough: (s) => chalk.strikethrough(s),
    underline: (s) => chalk.underline(s),
    codeBlockIndent: "  ",
  };

  const editor: EditorTheme = {
    borderColor: (s) => chalk.hex("#374151")(s),
    selectList,
  };

  return {
    accent: (s) => chalk.hex("#60a5fa")(s),
    accentBold: (s) => chalk.hex("#93c5fd").bold(s),
    brand: (s) => chalk.whiteBright.bold(s),
    muted: (s) => chalk.hex("#9ca3af")(s),
    dim: (s) => chalk.hex("#6b7280")(s),
    text: (s) => chalk.hex("#e5e7eb")(s),
    bold: (s) => chalk.whiteBright.bold(s),
    success: (s) => chalk.hex("#4ade80")(s),
    warning: (s) => chalk.hex("#fbbf24")(s),
    error: (s) => chalk.hex("#f87171")(s),
    border: (s) => chalk.hex("#374151")(s),
    borderFocused: (s) => chalk.hex("#4b5563")(s),
    userPromptBg: (s) => chalk.bgHex("#1f2430").whiteBright(s),
    userBadge: (s) => chalk.hex("#9ca3af").bold(s),
    assistantBadge: (s) => chalk.hex("#e5e7eb")(s),
    reasoningHeader: (s) => chalk.hex("#9ca3af").italic(s),
    reasoningBody: (s) => chalk.hex("#6b7280").italic(s),
    jumpPillBg: (s) => chalk.bgHex("#2b303b").hex("#e5e7eb")(s),
    modelTag: (s) => chalk.hex("#60a5fa")(s),
    inlineCode: (s) => chalk.hex("#93c5fd")(s),
    markdown,
    selectList,
    editor,
  };
}
