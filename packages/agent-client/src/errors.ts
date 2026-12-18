import type { FetchResponseLike } from "./platform";

export interface AgentApiErrorOptions {
  status: number;
  code: string;
  message: string;
  requestId?: string;
}

export class AgentApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;

  constructor(options: AgentApiErrorOptions) {
    super(options.message);
    this.name = "AgentApiError";
    this.status = options.status;
    this.code = options.code;
    this.requestId = options.requestId;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const maybeErr = error as { name?: unknown; code?: unknown };
  return maybeErr.name === "AbortError" || maybeErr.code === "ABORT_ERR";
}

interface ErrorEnvelope {
  error?: {
    code?: unknown;
    message?: unknown;
    request_id?: unknown;
  };
}

export async function parseErrorResponse(
  res: FetchResponseLike,
): Promise<AgentApiError> {
  const headerRequestId = res.headers.get("x-request-id") ?? undefined;
  let rawText = "";
  try {
    rawText = await res.text();
  } catch {
    rawText = "";
  }

  if (rawText) {
    try {
      const parsed = JSON.parse(rawText) as ErrorEnvelope;
      if (parsed && typeof parsed === "object" && parsed.error) {
        const code =
          typeof parsed.error.code === "string" && parsed.error.code
            ? parsed.error.code
            : `http_${res.status}`;
        const message =
          typeof parsed.error.message === "string" && parsed.error.message
            ? parsed.error.message
            : `Request failed with status ${res.status}`;
        const requestId =
          typeof parsed.error.request_id === "string" &&
          parsed.error.request_id
            ? parsed.error.request_id
            : headerRequestId;
        return new AgentApiError({
          status: res.status,
          code,
          message,
          requestId,
        });
      }
    } catch {
      // Fall through to plain text error message
    }
  }

  return new AgentApiError({
    status: res.status,
    code: `http_${res.status}`,
    message: rawText.trim() || `Request failed with status ${res.status}`,
    requestId: headerRequestId,
  });
}
