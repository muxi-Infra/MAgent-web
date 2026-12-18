import { spawnSync } from "node:child_process";

export interface ClipboardResult {
  ok: boolean;
  method: string;
  error?: string;
}

/**
 * Copy text to system clipboard (macOS pbcopy / Wayland wl-copy / X11 xclip|xsel / Windows clip),
 * falling back to OSC 52 terminal escape sequence for remote SSH sessions.
 */
export function copyToClipboard(
  text: string,
  writeOsc52?: (seq: string) => void,
): ClipboardResult {
  const candidates: Array<{ cmd: string; args: string[] }> =
    process.platform === "darwin"
      ? [{ cmd: "pbcopy", args: [] }]
      : process.platform === "win32"
        ? [{ cmd: "clip", args: [] }]
        : [
            { cmd: "wl-copy", args: [] },
            { cmd: "xclip", args: ["-selection", "clipboard"] },
            { cmd: "xsel", args: ["--clipboard", "--input"] },
          ];

  for (const { cmd, args } of candidates) {
    const res = spawnSync(cmd, args, {
      input: text,
      encoding: "utf8",
      stdio: ["pipe", "ignore", "ignore"],
    });
    if (!res.error && res.status === 0) {
      return { ok: true, method: cmd };
    }
  }

  if (writeOsc52) {
    const encoded = Buffer.from(text, "utf8").toString("base64");
    writeOsc52(`\x1b]52;c;${encoded}\x07`);
    return { ok: true, method: "osc52" };
  }

  return {
    ok: false,
    method: "none",
    error: "未找到可用的系统剪贴板工具 (pbcopy / wl-copy / xclip / xsel)",
  };
}

/**
 * Extract the last fenced code block from markdown text, or null if none exists.
 */
export function extractLastCodeBlock(markdown: string): string | null {
  const regex = /```[^\n]*\n([\s\S]*?)```/g;
  let last: string | null = null;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(markdown)) !== null) {
    last = match[1].replace(/\n$/, "");
  }
  return last;
}
