/**
 * Minimal cross-platform runtime abstractions (zero DOM dependency).
 * Compatible with Web browsers, Node.js 18+, and Expo / React Native (expo/fetch).
 */

export interface AbortSignalLike {
  readonly aborted: boolean;
}

export interface AbortControllerLike {
  readonly signal: AbortSignalLike;
  abort(reason?: unknown): void;
}

export interface ReadableStreamReaderLike {
  read(): Promise<{ done: boolean; value?: Uint8Array }>;
  releaseLock(): void;
}

export interface ReadableStreamLike {
  getReader(): ReadableStreamReaderLike;
}

export interface FetchResponseLike {
  ok: boolean;
  status: number;
  headers: {
    get(name: string): string | null;
  };
  body: ReadableStreamLike | null;
  text(): Promise<string>;
  json(): Promise<unknown>;
}

export interface FetchInitLike {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignalLike;
}

export type FetchLike = (
  input: string,
  init?: FetchInitLike,
) => Promise<FetchResponseLike>;

export interface TextDecoderLike {
  decode(input?: Uint8Array, options?: { stream?: boolean }): string;
}

interface GlobalRuntimeShape {
  fetch?: FetchLike;
  AbortController?: new () => AbortControllerLike;
  TextDecoder?: new (label?: string) => TextDecoderLike;
  crypto?: {
    randomUUID?: () => string;
  };
}

function getRuntime(): GlobalRuntimeShape {
  return globalThis as unknown as GlobalRuntimeShape;
}

export function createAbortController(): AbortControllerLike {
  const Ctor = getRuntime().AbortController;
  if (typeof Ctor === "function") {
    return new Ctor();
  }
  let aborted = false;
  return {
    signal: {
      get aborted() {
        return aborted;
      },
    },
    abort() {
      aborted = true;
    },
  };
}

export function createUtf8Decoder(): TextDecoderLike {
  const Ctor = getRuntime().TextDecoder;
  if (typeof Ctor === "function") {
    return new Ctor("utf-8");
  }
  throw new Error(
    "@muxi/agent-client requires a global TextDecoder implementation for UTF-8 SSE decoding.",
  );
}

export function getDefaultFetch(): FetchLike {
  const fn = getRuntime().fetch;
  if (typeof fn === "function") {
    return (input, init) => fn.call(globalThis, input, init);
  }
  throw new Error(
    "@muxi/agent-client requires fetchImpl or a global fetch implementation.",
  );
}

export function generateId(prefix: string): string {
  const uuid = getRuntime().crypto?.randomUUID?.();
  if (uuid) {
    return `${prefix}_${uuid.replace(/-/g, "").slice(0, 16)}`;
  }
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}${rand}`;
}
