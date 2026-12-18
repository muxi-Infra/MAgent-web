import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { z } from "zod";
import {
  CliConfigSchema,
  DEFAULT_CLI_CONFIG,
  PersistedCliConfigSchema,
  normalizeServerUrl,
  type CliConfig,
  type CliFlags,
} from "./types.js";

export { normalizeServerUrl };

const EnvBooleanSchema = z
  .string()
  .trim()
  .transform((val) => val.toLowerCase())
  .pipe(
    z.union([
      z.enum(["1", "true", "yes"]).transform(() => true),
      z.enum(["0", "false", "no"]).transform(() => false),
    ]),
  );

export function getDefaultConfigPath(env: NodeJS.ProcessEnv = process.env): string {
  const xdg = env.XDG_CONFIG_HOME?.trim();
  const base = xdg || join(homedir(), ".config");
  return join(base, "magent", "config.json");
}

function parseBoolEnv(val: string | undefined): boolean | undefined {
  if (val === undefined) return undefined;
  const parsed = EnvBooleanSchema.safeParse(val);
  return parsed.success ? parsed.data : undefined;
}

export function loadPersistedConfig(
  configPath = getDefaultConfigPath(),
): Partial<CliConfig> {
  try {
    const content = readFileSync(configPath, "utf8");
    const raw: unknown = JSON.parse(content);
    const parsed = PersistedCliConfigSchema.safeParse(raw);
    if (!parsed.success) return {};
    const out: Partial<CliConfig> = {};
    for (const [key, value] of Object.entries(parsed.data)) {
      if (value !== undefined) {
        (out as Record<string, unknown>)[key] = value;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function savePersistedConfig(
  patch: Partial<CliConfig>,
  configPath = getDefaultConfigPath(),
): CliConfig {
  const existing = loadPersistedConfig(configPath);
  const validated = CliConfigSchema.parse({
    ...DEFAULT_CLI_CONFIG,
    ...existing,
    ...patch,
  });

  const dir = dirname(configPath);
  mkdirSync(dir, { recursive: true });
  const tmpPath = `${configPath}.${process.pid}.tmp`;
  writeFileSync(tmpPath, `${JSON.stringify(validated, null, 2)}\n`, "utf8");
  renameSync(tmpPath, configPath);
  return validated;
}

export function resolveCliConfig(options?: {
  flags?: CliFlags;
  env?: NodeJS.ProcessEnv;
  configPath?: string;
}): CliConfig {
  const flags = options?.flags ?? {};
  const env = options?.env ?? process.env;
  const persisted = loadPersistedConfig(
    options?.configPath ?? getDefaultConfigPath(env),
  );

  const envServer = env.MAGENT_SERVER_URL?.trim() || undefined;
  const envUser = env.MAGENT_USER_ID?.trim() || undefined;
  const envToken = env.MAGENT_TOKEN?.trim();
  const envProfile = env.MAGENT_PROFILE?.trim() || undefined;
  const envShowReasoning = parseBoolEnv(env.MAGENT_SHOW_REASONING);

  let showReasoning =
    persisted.showReasoning ?? DEFAULT_CLI_CONFIG.showReasoning;
  if (envShowReasoning !== undefined) showReasoning = envShowReasoning;
  if (flags.showReasoning) showReasoning = true;
  if (flags.noReasoning) showReasoning = false;

  const candidate = {
    serverUrl:
      flags.serverUrl?.trim() ||
      envServer ||
      persisted.serverUrl ||
      DEFAULT_CLI_CONFIG.serverUrl,
    userId:
      flags.userId?.trim() ||
      envUser ||
      persisted.userId ||
      DEFAULT_CLI_CONFIG.userId,
    token:
      flags.token?.trim() ??
      envToken ??
      persisted.token ??
      DEFAULT_CLI_CONFIG.token,
    profile:
      flags.profile?.trim() ||
      envProfile ||
      persisted.profile ||
      DEFAULT_CLI_CONFIG.profile,
    showReasoning,
    showToolDetails:
      persisted.showToolDetails ?? DEFAULT_CLI_CONFIG.showToolDetails,
  };

  return CliConfigSchema.parse(candidate);
}
