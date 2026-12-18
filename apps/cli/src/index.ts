import chalk from "chalk";
import { CLI_VERSION, formatUsage, parseCliArgs } from "./cli-args.js";
import { resolveCliConfig } from "./config/store.js";
import { runAskMode } from "./modes/ask.js";
import { runTuiMode } from "./modes/tui.js";
import { createCliClient } from "./runtime/client.js";

async function main(): Promise<void> {
  let command;
  try {
    command = parseCliArgs(process.argv.slice(2));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`${chalk.red("参数错误:")} ${msg}\n`);
    process.exit(1);
  }

  if (command.kind === "help") {
    process.stdout.write(`${formatUsage()}\n`);
    return;
  }

  if (command.kind === "version") {
    process.stdout.write(`${CLI_VERSION}\n`);
    return;
  }

  let config;
  try {
    config = resolveCliConfig({ flags: command.flags });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`${chalk.red("配置校验失败:")} ${msg}\n`);
    process.exit(1);
  }

  if (command.kind === "ask") {
    const client = createCliClient(config);
    const result = await runAskMode({
      client,
      config,
      flags: command.flags,
      prompt: command.prompt,
    });
    process.exit(result.exitCode);
  }

  const exitCode = await runTuiMode({
    config,
    flags: command.flags,
  });
  process.exit(exitCode);
}

void main();
