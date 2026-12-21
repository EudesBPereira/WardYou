import { env } from "@/lib/env";
import { useSession, getAccessToken } from "@/stores/session";
import type { AuthResponse } from "./types";

export class ApiError extends Error {
  status: number;
  /** Codigo estavel do servidor (`{ message, code }`), ex. "ELDER_CONSENT_REQUIRED". */
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
  auth?: boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
}

/**
 * Tempo maximo de uma chamada. O React Native no Android cria o OkHttp com
 * connect/read/write timeout = 0, isto e, INFINITO
 * (OkHttpClientProvider.kt). Uma chamada feita no instante em que a rede some
 * fica pendurada para sempre: em 2026-12-21 um SOS disparado em modo aviao
 * ficou em "Enviando o alerta..." e nao saiu nem com a rede de volta.
 */
export const REQUEST_TIMEOUT_MS = 30_000;

/** Falha de rede ou tempo esgotado: nao houve resposta do servidor. */
export class NetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NetworkError";
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  outer?: AbortSignal,
): Promise<{ res: Response; done: () => void }> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const forward = () => controller.abort();
  outer?.addEventListener("abort", forward);
  const done = () => {
    clearTimeout(timer);
    outer?.removeEventListener("abort", forward);
  };
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    return { res, done };
  } catch (e) {
    done();
    // Aborto pedido por quem chamou continua sendo aborto (React Query cancela assim).
    if (outer?.aborted && !timedOut) throw e;
    throw new NetworkError(timedOut ? `sem resposta em ${timeoutMs} ms` : e instanceof Error ? e.message : String(e));
  }
}

let refreshPromise: Promise<boolean> | null = null;

async function refreshWith(refreshToken: string): Promise<AuthResponse | "invalid" | "error"> {
  try {
    const { res, done } = await fetchWithTimeout(
      `${env.apiBaseUrl}/api/v1/auth/refresh-token`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refreshToken }) },
      REQUEST_TIMEOUT_MS,
    );
    try {
      if (res.ok) return (await res.json()) as AuthResponse;
    } finally {
      done();
    }
    // 4xx = the token is genuinely rejected; 5xx/other = transient.
    return res.status >= 400 && res.status < 500 ? "invalid" : "error";
  } catch {
    return "error"; // network failure — never a reason to log out
  }
}

async function doRefresh(): Promise<boolean> {
  // Start from the FRESHEST stored token: a headless background task (trip FGS,
  // parental/trip push) may have rotated it in storage while our in-memory copy
  // went stale. Using the stale one would 401 and log the user out mid-session.
  const stored = await useSession.getState().reloadFromStorage();
  const refreshToken = stored?.refreshToken ?? useSession.getState().session?.refreshToken;
  if (!refreshToken) return false;

  let result = await refreshWith(refreshToken);

  // If it was rejected, a concurrent refresher may have JUST rotated the token
  // in storage — adopt that and try once more before giving up.
  if (result === "invalid") {
    const latest = await useSession.getState().reloadFromStorage();
    if (latest && latest.refreshToken !== refreshToken) {
      result = await refreshWith(latest.refreshToken);
    }
  }

  if (result === "invalid") {
    await useSession.getState().clear();
    return false;
  }
  if (result === "error") return false; // keep the session; retry on the next call

  await useSession.getState().updateTokens(
    result.accessToken,
    result.refreshToken,
    result.accessTokenExpiresAt,
    result.refreshTokenExpiresAt,
  );
  return true;
}

/** Refresh once, sharing a single in-flight request across concurrent 401s. */
function refreshTokens(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = doRefresh().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

async function send<T>(path: string, options: RequestOptions, retrying = false): Promise<T> {
  const { method = "GET", body, auth = true, signal, timeoutMs = REQUEST_TIMEOUT_MS } = options;

  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (auth) {
    const token = getAccessToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  const { res, done } = await fetchWithTimeout(
    `${env.apiBaseUrl}${path}`,
    { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined },
    timeoutMs,
    signal,
  );
  try {
    return await readResponse<T>(res, path, options, retrying);
  } finally {
    done();
  }
}

async function readResponse<T>(res: Response, path: string, options: RequestOptions, retrying: boolean): Promise<T> {
  if (res.status === 401 && options.auth !== false && !retrying) {
    const ok = await refreshTokens();
    if (ok) return send<T>(path, options, true);
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let code: string | undefined;
    try {
      const data = await res.json();
      message = (data?.message as string) ?? (data?.title as string) ?? message;
      if (typeof data?.code === "string") code = data.code;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(res.status, message, code);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/**
 * Renova a sessao fora de uma chamada HTTP -- hoje so o realtime usa: o
 * servidor derruba o socket quando o access token vence, e quem reconecta
 * precisa de um token novo. Compartilha o mesmo refresh em voo das 401.
 */
export const refreshSession = (): Promise<boolean> => refreshTokens();

export const apiClient = {
  get: <T>(path: string, signal?: AbortSignal) => send<T>(path, { method: "GET", signal }),
  post: <T>(path: string, body?: unknown, auth = true, timeoutMs?: number) =>
    send<T>(path, { method: "POST", body, auth, timeoutMs }),
  put: <T>(path: string, body?: unknown) => send<T>(path, { method: "PUT", body }),
  del: <T>(path: string, body?: unknown) => send<T>(path, { method: "DELETE", body }),
};
