import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseCliArgs } from "../cli-args.js";
import {
  loadPersistedConfig,
  resolveCliConfig,
  savePersistedConfig,
} from "../config/store.js";

const tempDirs: string[] = [];

function createTempConfigPath(): string {
  const dir = mkdtempSync(join(tmpdir(), "magent-cli-test-"));
  tempDirs.push(dir);
  return join(dir, "config.json");
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("CLI config with Zod v4", () => {
  it("applies precedence: CLI flags > env > persisted file > defaults", () => {
    const cfgPath = createTempConfigPath();
    savePersistedConfig(
      {
        serverUrl: "http://persisted:8080/",
        userId: "persisted-user",
        profile: "coder",
        showReasoning: true,
      },
      cfgPath,
    );

    const fromFile = resolveCliConfig({ configPath: cfgPath, env: {} });
    expect(fromFile.serverUrl).toBe("http://persisted:8080");
    expect(fromFile.userId).toBe("persisted-user");
    expect(fromFile.profile).toBe("coder");
    expect(fromFile.showReasoning).toBe(true);

    const fromEnv = resolveCliConfig({
      configPath: cfgPath,
      env: {
        MAGENT_SERVER_URL: "https://env.example.com///",
        MAGENT_USER_ID: "env-user",
        MAGENT_SHOW_REASONING: "false",
      },
    });
    expect(fromEnv.serverUrl).toBe("https://env.example.com");
    expect(fromEnv.userId).toBe("env-user");
    expect(fromEnv.showReasoning).toBe(false);

    const fromFlags = resolveCliConfig({
      configPath: cfgPath,
      env: {
        MAGENT_SERVER_URL: "https://env.example.com",
        MAGENT_USER_ID: "env-user",
      },
      flags: {
        serverUrl: "http://127.0.0.1:9090/",
        userId: "flag-user",
        showReasoning: true,
      },
    });
    expect(fromFlags.serverUrl).toBe("http://127.0.0.1:9090");
    expect(fromFlags.userId).toBe("flag-user");
    expect(fromFlags.showReasoning).toBe(true);
  });

  it("gracefully ignores invalid persisted fields without breaking valid ones", () => {
    const cfgPath = createTempConfigPath();
    writeFileSync(
      cfgPath,
      JSON.stringify({
        serverUrl: "not-a-valid-url",
        userId: "good-user",
        showReasoning: "invalid-bool",
      }),
      "utf8",
    );

    const persisted = loadPersistedConfig(cfgPath);
    expect(persisted.serverUrl).toBeUndefined();
    expect(persisted.showReasoning).toBeUndefined();
    expect(persisted.userId).toBe("good-user");

    const resolved = resolveCliConfig({ configPath: cfgPath, env: {} });
    expect(resolved.serverUrl).toBe("http://127.0.0.1:8080");
    expect(resolved.userId).toBe("good-user");
  });

  it("rejects invalid server URL passed explicitly via CLI flags", () => {
    const cfgPath = createTempConfigPath();
    expect(() =>
      resolveCliConfig({
        configPath: cfgPath,
        env: {},
        flags: { serverUrl: "ftp://invalid.local" },
      }),
    ).toThrow(/http/);
  });
});

describe("parseCliArgs", () => {
  it("parses default TUI mode, ask mode, and flags", () => {
    expect(parseCliArgs(["--server", "http://127.0.0.1:8080"])).toEqual({
      kind: "tui",
      flags: {
        serverUrl: "http://127.0.0.1:8080",
        userId: undefined,
        token: undefined,
        profile: undefined,
        conversationId: undefined,
        showReasoning: undefined,
        noReasoning: undefined,
        debugSse: undefined,
        json: undefined,
      },
    });

    const askCmd = parseCliArgs([
      "ask",
      "--debug-sse",
      "-c",
      "conv_1",
      "hello",
      "world",
    ]);
    expect(askCmd).toMatchObject({
      kind: "ask",
      prompt: "hello world",
      flags: {
        debugSse: true,
        conversationId: "conv_1",
      },
    });

    expect(() => parseCliArgs(["unknown-cmd"])).toThrow(/未知子命令/);
  });
});
