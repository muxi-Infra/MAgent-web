import {
  createAgentClient,
  createAgentVanillaStore,
  type AgentClient,
  type AgentVanillaStore,
  type FetchLike,
} from "@muxi/agent-client/vanilla";
import type { CliConfig } from "../config/types.js";

export interface CliRuntimeHandle {
  client: AgentClient;
  store: AgentVanillaStore;
  getConfig(): CliConfig;
  updateConfig(patch: Partial<CliConfig>): CliConfig;
}

export function buildAuthHeaders(config: CliConfig): Record<string, string> {
  const headers: Record<string, string> = {
    "X-Channel": "cli",
  };
  if (config.token.trim()) {
    headers.Authorization = `Bearer ${config.token.trim()}`;
  } else if (config.userId.trim()) {
    headers["X-User-ID"] = config.userId.trim();
  }
  return headers;
}

export function createCliClient(
  config: CliConfig,
  fetchImpl?: FetchLike,
): AgentClient {
  return createAgentClient({
    baseUrl: config.serverUrl,
    fetchImpl,
    getHeaders: () => buildAuthHeaders(config),
  });
}

export function createCliRuntime(
  initialConfig: CliConfig,
  fetchImpl?: FetchLike,
): CliRuntimeHandle {
  let currentConfig: CliConfig = { ...initialConfig };
  const client = createAgentClient({
    baseUrl: currentConfig.serverUrl,
    fetchImpl,
    getHeaders: () => buildAuthHeaders(currentConfig),
  });
  const store = createAgentVanillaStore(client);

  return {
    client,
    store,
    getConfig() {
      return { ...currentConfig };
    },
    updateConfig(patch) {
      currentConfig = { ...currentConfig, ...patch };
      return { ...currentConfig };
    },
  };
}
