import axios, { AxiosError, type InternalAxiosRequestConfig } from "axios";
import { API_BASE_URL } from "./constants";
import { clearOfflineUserData } from "./offline/offlineQueue";
import { cacheResponse, getCachedResponse } from "./offline/offlineApiCache";

/**
 * Site-wide maintenance (503 + `code: "maintenance"` from the backend).
 *
 * This is NOT an auth failure: the user's tokens are still valid, the platform
 * is simply closed. Callers must not log out or fall back to cached data.
 */
export function isMaintenanceError(error: unknown): boolean {
  if (!axios.isAxiosError(error)) return false;
  const response = error.response;
  return (
    response?.status === 503 &&
    (response.data as { code?: string } | undefined)?.code === "maintenance"
  );
}

/**
 * A refresh the server actively refused (401/403, or 400 from the refresh endpoint when the
 * refresh cookie is missing or malformed): the credentials are gone, so the session ends.
 * Anything else (no response, timeout, 5xx, 429) is a transient failure and must keep
 * the session and the offline queue, which holds work the user has not sent yet.
 */
export function isAuthRejection(error: unknown): boolean {
  if (!axios.isAxiosError(error)) return false;
  const status = error.response?.status;
  if (status === 401 || status === 403) return true;
  return status === 400 && !!error.config?.url?.includes("/auth/token/refresh/");
}

export const RATE_LIMIT_TOAST_ID = "rate-limit-error";

interface HttpErrorLike {
  response?: {
    status?: unknown;
    headers?: unknown;
    data?: unknown;
  };
}

/** Extracts the numeric HTTP status from an AxiosError or plain response-like error object. */
export function getErrorStatus(error: unknown): number | null {
  if (!error || typeof error !== "object" || !("response" in error)) return null;
  const status = (error as HttpErrorLike).response?.status;
  return typeof status === "number" && Number.isFinite(status) ? status : null;
}

/** True when the error represents an HTTP 429 Too Many Requests response. */
export function isRateLimitError(error: unknown): boolean {
  return getErrorStatus(error) === 429;
}

function readHeaderCaseInsensitive(headers: unknown, name: string): unknown {
  if (!headers || typeof headers !== "object") return undefined;
  const getter = (headers as { get?: unknown }).get;
  if (typeof getter === "function") {
    return (getter as (headerName: string) => unknown).call(headers, name);
  }
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers as Record<string, unknown>)) {
    if (key.toLowerCase() === target) return value;
  }
  return undefined;
}

/** Parses Retry-After (seconds or HTTP-date) or DRF throttle detail into whole seconds to wait. */
export function getRateLimitRetryAfterSeconds(error: unknown): number | null {
  if (!isRateLimitError(error)) return null;
  const response = (error as HttpErrorLike).response;
  const rawHeader = readHeaderCaseInsensitive(response?.headers, "retry-after");
  if (rawHeader !== undefined && rawHeader !== null) {
    const trimmed = String(rawHeader).trim();
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      const seconds = Math.ceil(Number(trimmed));
      return seconds > 0 ? seconds : null;
    }
    const parsedMs = Date.parse(trimmed);
    if (Number.isFinite(parsedMs) && parsedMs > Date.now()) {
      return Math.ceil((parsedMs - Date.now()) / 1000);
    }
  }
  const data = response?.data as { detail?: unknown } | undefined;
  if (typeof data?.detail === "string") {
    const match = data.detail.match(/expected available in (\d+)\s+second/i);
    if (match) {
      const seconds = Number(match[1]);
      return seconds > 0 ? seconds : null;
    }
  }
  return null;
}

/** Formats a user-facing rate-limit message, including wait time from Retry-After when available. */
export function formatRateLimitMessage(error: unknown): string {
  const seconds = getRateLimitRetryAfterSeconds(error);
  if (seconds === null) {
    return "Too many requests — please wait a moment and try again.";
  }
  if (seconds <= 60) {
    return `Too many requests — please wait ${seconds} ${seconds === 1 ? "second" : "seconds"} and try again.`;
  }
  const minutes = Math.ceil(seconds / 60);
  return `Too many requests — please wait about ${minutes} ${minutes === 1 ? "minute" : "minutes"} and try again.`;
}

/**
 * React Query retry policy: retry transient/5xx/network errors once,
 * but never retry 4xx client errors (including 429) or maintenance 503s.
 */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (failureCount >= 1) return false;
  if (isMaintenanceError(error)) return false;
  const status = getErrorStatus(error);
  if (status !== null && status >= 400 && status < 500) return false;
  return true;
}

const REFRESH_TIMEOUT_MS = 10_000;
const DEFAULT_TIMEOUT_MS = 10_000;
/** A file is built while the browser waits: allow what the server allows before giving up. */
const DOWNLOAD_TIMEOUT_MS = 120_000;

const MAINTENANCE_ACTIVE_EVENT = "maintenance:active";

/** `responseType: "blob"` also wraps a JSON refusal in a Blob: unwrap it, so callers read it as usual. */
async function unwrapBlobError(error: AxiosError): Promise<void> {
  const body = error.response?.data;
  if (!error.response || !(body instanceof Blob)) return;
  try {
    error.response.data = JSON.parse(await body.text());
  } catch {
    // Not JSON (a proxy's HTML page): there is nothing for the user to read in it.
  }
}

const announceMaintenance = () => {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(MAINTENANCE_ACTIVE_EVENT));
  }
};

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: DEFAULT_TIMEOUT_MS,
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
  },
});

// JWT token utilities
function decodeToken(token: string): { exp: number } | null {
  try {
    const base64Url = token.split(".")[1];
    const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split("")
        .map((c) => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2))
        .join("")
    );
    return JSON.parse(jsonPayload);
  } catch {
    return null;
  }
}

function isTokenExpiringSoon(token: string, bufferSeconds: number = 120): boolean {
  const decoded = decodeToken(token);
  if (!decoded?.exp) return true;
  const expiryTime = decoded.exp * 1000;
  const currentTime = Date.now();
  return expiryTime - currentTime < bufferSeconds * 1000;
}

// Token refresh state
let refreshPromise: Promise<string> | null = null;
let accessToken: string | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
}

/** In-memory access token for non-axios callers (the offline queue replay), refreshed if expiring. */
export async function getFreshAccessToken(): Promise<string | null> {
  if (accessToken && !isTokenExpiringSoon(accessToken)) return accessToken;
  try {
    return await performTokenRefresh();
  } catch {
    return null;
  }
}

function clearAuthAndRedirect() {
  clearOfflineUserData();
  localStorage.removeItem("user");
  accessToken = null;
  if (typeof window !== "undefined" && window.location.pathname !== "/login") {
    window.location.href = "/login";
  }
}

/**
 * Refresh tokens rotate and the old one is blacklisted, so two tabs that refresh at the same
 * moment (a restored multi-tab session, two windows) race on the same cookie and the loser is
 * logged out. The Web Locks API serialises refreshes across tabs: the second tab waits, then
 * refreshes with the cookie the first tab just rotated. Browsers without it (and jsdom) fall
 * back to an unlocked call.
 */
export function withRefreshLock<T>(task: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  return locks ? locks.request("engtracker-token-refresh", task) : task();
}

async function performTokenRefresh(): Promise<string> {
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async () => {
    try {
      const { data } = await withRefreshLock(() =>
        axios.post(
          `${API_BASE_URL}/auth/token/refresh/`,
          {},
          { withCredentials: true, timeout: REFRESH_TIMEOUT_MS }
        )
      );
      accessToken = data.access;
      return data.access;
    } catch (error) {
      // Maintenance is not an auth failure: keep the session so it resumes
      // when the platform reopens. The same holds for a network error, timeout,
      // 5xx or 429: only a refused refresh (401/403) ends the session.
      if (isMaintenanceError(error)) {
        announceMaintenance();
      } else if (isAuthRejection(error)) {
        clearAuthAndRedirect();
      }
      throw error;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

// Request interceptor: attach access token and refresh proactively if expiring
api.interceptors.request.use(
  // fallow-ignore-next-line complexity
  async (config: InternalAxiosRequestConfig) => {
    let token = accessToken;

    if (config.responseType === "blob" && config.timeout === DEFAULT_TIMEOUT_MS) {
      config.timeout = DOWNLOAD_TIMEOUT_MS;
    }

    // The maintenance status endpoint ignores auth server-side; refreshing for
    // it would abort the one call the maintenance screen depends on (a 503
    // refresh rejects the request before it is sent).
    const isMaintenanceStatusCall = config.url?.includes("/dashboard/maintenance/");

    // Proactive token refresh: if token is expiring soon, refresh before request
    if (
      token &&
      !isMaintenanceStatusCall &&
      isTokenExpiringSoon(token) &&
      !config.url?.includes("/auth/token/refresh/")
    ) {
      if (!refreshPromise) {
        try {
          token = await performTokenRefresh();
        } catch (error) {
          // Refresh failed. performTokenRefresh already ended the session when the
          // server refused it; a transient failure keeps session and queue.
          return Promise.reject(error);
        }
      } else {
        token = await performTokenRefresh();
      }
    }

    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor: refresh token on 401 (reactive fallback)
api.interceptors.response.use(
  (response) =>
    response.config.method?.toLowerCase() === "get" ? cacheResponse(response) : response,
  // fallow-ignore-next-line complexity
  async (error: AxiosError) => {
    await unwrapBlobError(error);
    // Maintenance must never be answered from the offline cache: the cached
    // body is stale data from before the platform closed, and swallowing the
    // 503 would keep the maintenance screen from appearing.
    if (isMaintenanceError(error)) {
      announceMaintenance();
      return Promise.reject(error);
    }
    const isGet = error.config?.method?.toLowerCase() === "get";
    const isNetworkOrServerDown =
      !error.response || [502, 503, 504].includes(error.response.status);
    if (isGet && isNetworkOrServerDown && error.config) {
      const cached = getCachedResponse(error.config);
      if (cached) return cached;
    }
    const originalRequest = error.config as InternalAxiosRequestConfig & { _retry?: boolean };

    if (error.response?.status === 401 && originalRequest && !originalRequest._retry) {
      originalRequest._retry = true;

      // Skip refresh for auth endpoints to prevent infinite loops
      if (originalRequest.url?.includes("/auth/token/") || window.location.pathname === "/login") {
        clearAuthAndRedirect();
        return Promise.reject(error);
      }

      if (!refreshPromise) {
        try {
          const newToken = await performTokenRefresh();
          if (originalRequest.headers) {
            originalRequest.headers.Authorization = `Bearer ${newToken}`;
          }
          return api(originalRequest);
        } catch (refreshError) {
          if (isAuthRejection(refreshError)) clearAuthAndRedirect();
          return Promise.reject(refreshError);
        }
      }

      try {
        const token = await performTokenRefresh();
        if (originalRequest.headers) {
          originalRequest.headers.Authorization = `Bearer ${token}`;
        }
        return api(originalRequest);
      } catch (refreshError) {
        if (isAuthRejection(refreshError)) clearAuthAndRedirect();
        return Promise.reject(refreshError);
      }
    }

    return Promise.reject(error);
  }
);

export default api;
