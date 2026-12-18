import {
  createAgentClient,
  createAgentStore,
  type FetchInitLike,
  type FetchResponseLike,
} from "@muxi/agent-client";

const DEV_USER_STORAGE_KEY = "magent.dev_user_id";
const DEFAULT_DEV_USER_ID = "dev-user-1";

export function getDevUserId(): string {
  try {
    const stored = window.localStorage.getItem(DEV_USER_STORAGE_KEY);
    if (stored && stored.trim()) {
      return stored.trim();
    }
  } catch {
    // Ignore storage access errors (e.g. private browsing)
  }
  return DEFAULT_DEV_USER_ID;
}

export function setDevUserId(userId: string): string {
  const normalized = userId.trim() || DEFAULT_DEV_USER_ID;
  try {
    window.localStorage.setItem(DEV_USER_STORAGE_KEY, normalized);
  } catch {
    // Ignore storage errors
  }
  return normalized;
}

const apiBase =
  typeof __PUBLIC_API_BASE__ !== "undefined" ? __PUBLIC_API_BASE__ : "";

export const webAgentClient = createAgentClient({
  baseUrl: apiBase,
  fetchImpl: (input: string, init?: FetchInitLike) =>
    window.fetch(
      input,
      init as RequestInit | undefined,
    ) as unknown as Promise<FetchResponseLike>,
  getHeaders: () => ({
    "X-Channel": "web",
    "X-User-ID": getDevUserId(),
  }),
});

export const useWebAgentStore = createAgentStore(webAgentClient);
