import { z } from "zod";

export const DEFAULT_SERVER_URL = "http://127.0.0.1:8080";

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return DEFAULT_SERVER_URL;
  return trimmed.replace(/\/+$/, "");
}

const serverUrlSchema = z
  .string()
  .trim()
  .min(1)
  .refine(
    (val) => {
      try {
        const parsed = new URL(val);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "serverUrl 必须是有效的 http:// 或 https:// URL" },
  )
  .transform((val) => normalizeServerUrl(val));

export const CliConfigSchema = z.object({
  serverUrl: serverUrlSchema.default(DEFAULT_SERVER_URL),
  userId: z.string().trim().min(1).default("dev-user-1"),
  token: z.string().trim().default(""),
  profile: z.string().trim().min(1).default("assistant"),
  showReasoning: z.boolean().default(false),
  showToolDetails: z.boolean().default(false),
});

/**
 * Partial persisted config schema: invalid individual fields fall back to undefined
 * so a single typo in ~/.config/magent/config.json won't break CLI startup.
 */
export const PersistedCliConfigSchema = z.object({
  serverUrl: serverUrlSchema.optional().catch(undefined),
  userId: z.string().trim().min(1).optional().catch(undefined),
  token: z.string().trim().optional().catch(undefined),
  profile: z.string().trim().min(1).optional().catch(undefined),
  showReasoning: z.boolean().optional().catch(undefined),
  showToolDetails: z.boolean().optional().catch(undefined),
});

export type CliConfig = z.infer<typeof CliConfigSchema>;

export const DEFAULT_CLI_CONFIG: CliConfig = CliConfigSchema.parse({});

export const CliFlagsSchema = z.object({
  serverUrl: z.string().optional(),
  userId: z.string().optional(),
  token: z.string().optional(),
  profile: z.string().optional(),
  conversationId: z.string().optional(),
  showReasoning: z.boolean().optional(),
  noReasoning: z.boolean().optional(),
  debugSse: z.boolean().optional(),
  json: z.boolean().optional(),
  help: z.boolean().optional(),
  version: z.boolean().optional(),
});

export type CliFlags = z.infer<typeof CliFlagsSchema>;

export type CliCommand =
  | {
      kind: "tui";
      flags: CliFlags;
    }
  | {
      kind: "ask";
      prompt: string;
      flags: CliFlags;
    }
  | {
      kind: "help";
    }
  | {
      kind: "version";
    };
