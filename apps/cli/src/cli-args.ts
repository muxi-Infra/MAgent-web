import { parseArgs } from "node:util";
import type { CliCommand, CliFlags } from "./config/types.js";

export const CLI_VERSION = "0.1.0";

export function formatUsage(): string {
  return [
    "MAgent CLI — Muxi Agent 终端客户端",
    "",
    "用法:",
    "  magent [options]                   启动全屏交互式 TUI",
    "  magent ask [options] [prompt...]   单次提问 / 管道模式（流式输出到 stdout）",
    "",
    "通用选项:",
    "  -s, --server <url>      MAgent-server 地址 (默认: http://127.0.0.1:8080)",
    "  -u, --user <id>         开发态 X-User-ID (默认: dev-user-1，与 Web 互通)",
    "  -t, --token <jwt>       Bearer Token（设置后优先发送 Authorization 头）",
    "  -p, --profile <name>    默认 Profile 名称 (默认: assistant)",
    "  -c, --conv <id>         直接打开或续聊指定会话 ID",
    "      --show-reasoning    默认展开思考过程",
    "      --no-reasoning      不展示思考过程（ask 模式）",
    "  -h, --help              显示帮助信息",
    "  -v, --version           显示版本号",
    "",
    "ask 专属选项:",
    "      --debug-sse         打印原始 SSE 事件帧到 stderr（便于服务端联调）",
    "      --json              以结构化 JSON 输出最终结果到 stdout",
    "",
    "环境变量:",
    "  MAGENT_SERVER_URL / MAGENT_USER_ID / MAGENT_TOKEN / MAGENT_PROFILE / MAGENT_SHOW_REASONING",
    "",
    "示例:",
    "  magent",
    "  magent --server http://127.0.0.1:8080 --user dev-user-1",
    '  magent ask "用通俗的例子解释一下 Go 的 context"',
    '  git diff | magent ask "帮我做一下 code review"',
    '  magent ask --debug-sse "你好"',
  ].join("\n");
}

export function parseCliArgs(argv: string[]): CliCommand {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    strict: true,
    options: {
      server: { type: "string", short: "s" },
      user: { type: "string", short: "u" },
      token: { type: "string", short: "t" },
      profile: { type: "string", short: "p" },
      conv: { type: "string", short: "c" },
      "show-reasoning": { type: "boolean" },
      "no-reasoning": { type: "boolean" },
      "debug-sse": { type: "boolean" },
      json: { type: "boolean" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
    },
  });

  if (values.help) {
    return { kind: "help" };
  }
  if (values.version) {
    return { kind: "version" };
  }

  const flags: CliFlags = {
    serverUrl: values.server,
    userId: values.user,
    token: values.token,
    profile: values.profile,
    conversationId: values.conv,
    showReasoning: values["show-reasoning"],
    noReasoning: values["no-reasoning"],
    debugSse: values["debug-sse"],
    json: values.json,
  };

  if (positionals[0] === "ask") {
    return {
      kind: "ask",
      prompt: positionals.slice(1).join(" ").trim(),
      flags,
    };
  }

  if (positionals.length > 0) {
    throw new Error(
      `未知子命令或参数: ${positionals.join(" ")}\n提示: 单次提问请使用 magent ask "<内容>"，输入 magent --help 查看帮助。`,
    );
  }

  return {
    kind: "tui",
    flags,
  };
}
