import { describe, it, expect, vi, afterEach } from "vitest";
import {
  AxiosError,
  AxiosHeaders,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from "axios";
import {
  formatRateLimitMessage,
  getErrorStatus,
  getRateLimitRetryAfterSeconds,
  isRateLimitError,
  shouldRetryQuery,
} from "./api";

const config = { method: "get", url: "/overtime/logs/" } as InternalAxiosRequestConfig;

const makeAxiosError = (
  status: number,
  options?: { headers?: Record<string, string> | AxiosHeaders; data?: unknown }
) =>
  new AxiosError("request failed", "ERR_BAD_RESPONSE", config, null, {
    status,
    statusText: "Status",
    headers: options?.headers ?? {},
    data: options?.data ?? {},
    config,
  } as AxiosResponse);

afterEach(() => {
  vi.useRealTimers();
});

describe("getErrorStatus and isRateLimitError", () => {
  it("extracts numeric status from AxiosError and plain response objects", () => {
    expect(getErrorStatus(makeAxiosError(429))).toBe(429);
    expect(getErrorStatus({ response: { status: 404 } })).toBe(404);
    expect(getErrorStatus(new Error("boom"))).toBeNull();
    expect(getErrorStatus(null)).toBeNull();
  });

  it("identifies 429 responses cleanly", () => {
    expect(isRateLimitError(makeAxiosError(429))).toBe(true);
    expect(isRateLimitError({ response: { status: 429 } })).toBe(true);
    expect(isRateLimitError(makeAxiosError(500))).toBe(false);
    expect(isRateLimitError(new Error("Network Error"))).toBe(false);
  });
});

describe("getRateLimitRetryAfterSeconds", () => {
  it("parses numeric Retry-After headers case-insensitively", () => {
    expect(
      getRateLimitRetryAfterSeconds(makeAxiosError(429, { headers: { "Retry-After": "45" } }))
    ).toBe(45);
    expect(
      getRateLimitRetryAfterSeconds({
        response: { status: 429, headers: { "retry-after": "12.2" } },
      })
    ).toBe(13);
  });

  it("reads Retry-After from AxiosHeaders.get()", () => {
    const headers = new AxiosHeaders();
    headers.set("Retry-After", "30");
    expect(getRateLimitRetryAfterSeconds(makeAxiosError(429, { headers }))).toBe(30);
  });

  it("parses HTTP-date Retry-After values relative to current time", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T12:00:00Z"));
    const err = makeAxiosError(429, {
      headers: { "Retry-After": "Fri, 04 Dec 2026 12:00:42 GMT" },
    });
    expect(getRateLimitRetryAfterSeconds(err)).toBe(42);
  });

  it("falls back to DRF throttle detail text when header is absent", () => {
    const err = makeAxiosError(429, {
      data: { detail: "Request was throttled. Expected available in 75 seconds." },
    });
    expect(getRateLimitRetryAfterSeconds(err)).toBe(75);
  });

  it("returns null for non-429 errors, zero values, or invalid Retry-After", () => {
    expect(
      getRateLimitRetryAfterSeconds(makeAxiosError(500, { headers: { "Retry-After": "10" } }))
    ).toBeNull();
    expect(
      getRateLimitRetryAfterSeconds(makeAxiosError(429, { headers: { "Retry-After": "0" } }))
    ).toBeNull();
    expect(
      getRateLimitRetryAfterSeconds(makeAxiosError(429, { headers: { "Retry-After": "nonsense" } }))
    ).toBeNull();
  });
});

describe("formatRateLimitMessage", () => {
  it("falls back to generic message when no wait duration is available", () => {
    expect(formatRateLimitMessage(makeAxiosError(429))).toBe(
      "Too many requests — please wait a moment and try again."
    );
  });

  it("formats singular and plural seconds when <= 60s", () => {
    expect(formatRateLimitMessage(makeAxiosError(429, { headers: { "Retry-After": "1" } }))).toBe(
      "Too many requests — please wait 1 second and try again."
    );
    expect(formatRateLimitMessage(makeAxiosError(429, { headers: { "Retry-After": "45" } }))).toBe(
      "Too many requests — please wait 45 seconds and try again."
    );
  });

  it("formats minutes when wait exceeds 60s", () => {
    expect(formatRateLimitMessage(makeAxiosError(429, { headers: { "Retry-After": "120" } }))).toBe(
      "Too many requests — please wait about 2 minutes and try again."
    );
    expect(formatRateLimitMessage(makeAxiosError(429, { headers: { "Retry-After": "61" } }))).toBe(
      "Too many requests — please wait about 2 minutes and try again."
    );
  });
});

describe("shouldRetryQuery", () => {
  it("never retries 4xx responses including 429", () => {
    for (const status of [400, 401, 403, 404, 429]) {
      expect(shouldRetryQuery(0, makeAxiosError(status))).toBe(false);
    }
  });

  it("never retries maintenance 503 responses", () => {
    const maintenance = makeAxiosError(503, { data: { code: "maintenance" } });
    expect(shouldRetryQuery(0, maintenance)).toBe(false);
  });

  it("retries 5xx and network errors once", () => {
    expect(shouldRetryQuery(0, makeAxiosError(500))).toBe(true);
    expect(shouldRetryQuery(1, makeAxiosError(500))).toBe(false);
    expect(shouldRetryQuery(0, new AxiosError("Network Error", "ERR_NETWORK", config))).toBe(true);
    expect(shouldRetryQuery(1, new AxiosError("Network Error", "ERR_NETWORK", config))).toBe(false);
  });
});
