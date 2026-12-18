import type { Profile } from "@muxi/agent-client/vanilla";
import type { CliTheme } from "../theme.js";
import { wrapAnsiCjk } from "./markdown-renderer.js";

export function renderWelcomeLines(options: {
  profile: Profile | undefined;
  width: number;
  theme: CliTheme;
}): string[] {
  const { profile, width, theme } = options;
  const safeWidth = Math.max(20, width);
  const lines: string[] = [];

  lines.push("");
  lines.push(`  ${theme.accent("✳")} ${theme.brand("MAgent")}`);
  if (profile) {
    lines.push(
      `  ${theme.muted(profile.display_name || profile.name)} ${theme.dim(`· ${profile.model}`)}`,
    );
    if (profile.welcome_message) {
      lines.push("");
      for (const row of wrapAnsiCjk(profile.welcome_message, safeWidth - 4)) {
        lines.push(`  ${theme.text(row)}`);
      }
    }

    if (profile.suggested_prompts.length > 0) {
      lines.push("");
      lines.push(`  ${theme.dim("试试按数字键直接发问:")}`);
      profile.suggested_prompts.slice(0, 4).forEach((prompt, idx) => {
        const prefix = theme.muted(`${idx + 1}.`);
        const wrapped = wrapAnsiCjk(prompt, Math.max(12, safeWidth - 8));
        lines.push(`    ${prefix} ${wrapped[0] ?? ""}`);
        for (let i = 1; i < wrapped.length; i++) {
          lines.push(`       ${wrapped[i]}`);
        }
      });
    }
  } else {
    lines.push(
      `  ${theme.muted("输入问题开始对话，输入 /resume 切换历史会话，/help 查看命令。")}`,
    );
  }

  lines.push("");
  return lines;
}
