/** Talks to the BLOXXY SHOP server. */

export class ApiError extends Error {
  code: string;
  status: number;
  /** The server's full JSON reply, when the error carries extra fields. */
  details?: unknown;
  constructor(message: string, code = "API_ERROR", status = 0, details?: unknown) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

/** True in the build that runs on Cloudflare, where the server is always there. */
export const LIVE = import.meta.env.VITE_LIVE === "1";

export async function call<T>(path: string, init?: RequestInit & { timeoutMs?: number }): Promise<T> {
  const { timeoutMs = 15000, ...rest } = init ?? {};
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`/api${path}`, {
      credentials: "same-origin",
      ...rest,
      signal: ctrl.signal,
      headers: { "Content-Type": "application/json", ...(rest.headers ?? {}) },
    });
    if ((res.headers.get("content-type") ?? "").includes("application/json")) {
      const data = await res.json();
      if (!res.ok || data?.ok === false) {
        throw new ApiError(data?.error || `Request failed (${res.status}).`, data?.code || "API_ERROR", res.status, data);
      }
      return data as T;
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
  } finally {
    clearTimeout(timer);
  }
  throw new ApiError("Could not reach the shop server. Check your connection and try again.", "NO_API", 0);
}

export interface ServerStatus {
  online: boolean;
  checking: boolean;
  /** True when the server offers accounts and sessions. */
  accounts: boolean;
}

/** The live site always has its server. Any other build looks for one, and is a preview without it. */
export const INITIAL_SERVER: ServerStatus = { online: LIVE, accounts: LIVE, checking: !LIVE };

export async function probeServer(): Promise<ServerStatus> {
  if (LIVE) return INITIAL_SERVER;
  try {
    const data = await call<{ service: string; accounts?: boolean }>("/health", { timeoutMs: 6000 });
    const online = data.service === "bloxxy-shop";
    return { online, checking: false, accounts: online && data.accounts === true };
  } catch {
    return { online: false, checking: false, accounts: false };
  }
}
