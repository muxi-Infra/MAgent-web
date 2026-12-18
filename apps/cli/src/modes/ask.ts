import {
  AgentApiError,
  isAbortError,
  type AgentClient,
  type SSEEvent,
  type Usage,
} from "@muxi/agent-client/vanilla";
import chalk from "chalk";
import type { CliConfig, CliFlags } from "../config/types.js";

export interface AskModeIO {
  stdin: NodeJS.ReadableStream & { isTTY?: boolean };
  stdout: { write(chunk: string): unknown };
  stderr: { write(chunk: string): unknown };
  registerSigint?: (handler: () => void) => () => void;
}

export interface AskModeResult {
  exitCode: number;
  conversationId: string;
  runId: string;
  text: string;
  reasoning: string;
  usage?: Usage;
  finishReason?: string;
}

async function readStdinAll(stream: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8").trim();
}

export async function runAskMode(options: {
  client: AgentClient;
  config: CliConfig;
  flags: CliFlags;
  prompt: string;
  io?: AskModeIO;
}): Promise<AskModeResult> {
  const io: AskModeIO = options.io ?? {
    stdin: process.stdin,
    stdout: process.stdout,
    stderr: process.stderr,
    registerSigint: (handler) => {
      process.on("SIGINT", handler);
      return () => process.off("SIGINT", handler);
    },
  };

  let pipedText = "";
  if (!io.stdin.isTTY) {
    pipedText = await readStdinAll(io.stdin);
  }

  const combinedPrompt = [pipedText, options.prompt.trim()]
    .filter(Boolean)
    .join("\n\n");

  if (!combinedPrompt) {
    io.stderr.write(
      `${chalk.red("错误:")} 请输入提问内容，或通过管道传入 stdin。\n示例: magent ask "解释一下 Go 的 context"\n`,
    );
    return {
      exitCode: 1,
      conversationId: options.flags.conversationId ?? "",
      runId: "",
      text: "",
      reasoning: "",
    };
  }

  const jsonMode = Boolean(options.flags.json);
  const debugSse = Boolean(options.flags.debugSse);
  const showReasoning = !options.flags.noReasoning && (options.config.showReasoning || debugSse);

  const abortController = new AbortController();
  let conversationId = options.flags.conversationId ?? "";
  let runId = "";
  let text = "";
  let reasoning = "";
  let usage: Usage | undefined;
  let finishReason: string | undefined;
  let abortedBySignal = false;
  let inReasoning = false;
  let hadTextOutput = false;
  let streamError: string | null = null;

  const onSigint = () => {
    abortedBySignal = true;
    abortController.abort();
    if (conversationId) {
      void options.client.stopRun(conversationId, runId || undefined).catch(() => {});
    }
  };
  const cleanupSigint = io.registerSigint?.(onSigint);

  try {
    await options.client.streamChat(
      {
        conversation_id: conversationId || undefined,
        profile: conversationId ? undefined : options.config.profile,
        parts: [{ type: "text", text: combinedPrompt }],
      },
      {
        signal: abortController.signal,
        onEvent(ev: SSEEvent) {
          if (debugSse) {
            io.stderr.write(`${chalk.dim(`[sse] ${ev.type}`)} ${JSON.stringify(ev)}\n`);
          }

          switch (ev.type) {
            case "run.started":
              conversationId = ev.conversation_id;
              runId = ev.run_id;
              break;
            case "reasoning.start":
              inReasoning = true;
              if (!jsonMode && showReasoning) {
                io.stderr.write(chalk.dim("[思考开始]\n"));
              }
              break;
            case "reasoning.delta":
              reasoning += ev.delta;
              if (!jsonMode && showReasoning) {
                io.stderr.write(chalk.dim(ev.delta));
              }
              break;
            case "reasoning.end":
              if (inReasoning && !jsonMode && showReasoning) {
                io.stderr.write(chalk.dim("\n[思考结束]\n"));
              }
              inReasoning = false;
              break;
            case "text.delta":
              text += ev.delta;
              if (!jsonMode) {
                hadTextOutput = true;
                io.stdout.write(ev.delta);
              }
              break;
            case "tool.start":
              if (!jsonMode) {
                io.stderr.write(chalk.yellow(`\n[工具调用] ${ev.name}...\n`));
              }
              break;
            case "tool.end":
              if (!jsonMode) {
                const icon = ev.state === "error" ? "✗" : "✓";
                io.stderr.write(
                  chalk.dim(`[工具结束] ${icon} ${ev.name} (${ev.duration_ms}ms)\n`),
                );
              }
              break;
            case "run.completed":
              finishReason = ev.finish_reason;
              usage = ev.usage;
              break;
            case "run.error":
              streamError = `${ev.code}: ${ev.message}`;
              break;
          }
        },
        onParseError(err) {
          io.stderr.write(`${chalk.yellow("[sse parse error]")} ${err.message}\n`);
        },
      },
    );
  } catch (err) {
    if (abortedBySignal || isAbortError(err)) {
      if (!jsonMode) {
        io.stderr.write(`\n${chalk.yellow("[已中断生成]")}\n`);
      }
      return {
        exitCode: 130,
        conversationId,
        runId,
        text,
        reasoning,
        usage,
        finishReason: "aborted",
      };
    }

    const msg =
      err instanceof AgentApiError
        ? `${err.code} (${err.status}): ${err.message}`
        : err instanceof Error
          ? err.message
          : String(err);
    io.stderr.write(`${chalk.red("请求失败:")} ${msg}\n`);
    return {
      exitCode: 1,
      conversationId,
      runId,
      text,
      reasoning,
      usage,
    };
  } finally {
    cleanupSigint?.();
  }

  if (streamError) {
    io.stderr.write(`\n${chalk.red("运行异常:")} ${streamError}\n`);
    return {
      exitCode: 1,
      conversationId,
      runId,
      text,
      reasoning,
      usage,
      finishReason: "error",
    };
  }

  if (jsonMode) {
    io.stdout.write(
      `${JSON.stringify(
        {
          conversation_id: conversationId,
          run_id: runId,
          finish_reason: finishReason ?? "stop",
          text,
          reasoning: reasoning || undefined,
          usage,
        },
        null,
        2,
      )}\n`,
    );
  } else {
    if (hadTextOutput && !text.endsWith("\n")) {
      io.stdout.write("\n");
    }
    const metaParts: string[] = [];
    if (conversationId) metaParts.push(`conv=${conversationId}`);
    if (usage) {
      metaParts.push(`tokens=${usage.input_tokens}in/${usage.output_tokens}out`);
    }
    if (metaParts.length > 0) {
      io.stderr.write(chalk.dim(`[${metaParts.join(" · ")}]\n`));
    }
  }

  return {
    exitCode: 0,
    conversationId,
    runId,
    text,
    reasoning,
    usage,
    finishReason: finishReason ?? "stop",
  };
}
