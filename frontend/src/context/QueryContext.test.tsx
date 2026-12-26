import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from "axios";
import { createQueryClient } from "./QueryContext";
import { RATE_LIMIT_TOAST_ID } from "@/lib/api";

vi.mock("sonner", () => ({
  toast: { error: vi.fn() },
}));

import { toast } from "sonner";

const reqConfig = { method: "get", url: "/test/" } as InternalAxiosRequestConfig;

const makeAxiosError = (
  status: number,
  options?: { headers?: Record<string, string>; data?: unknown }
) =>
  new AxiosError("err", "ERR_BAD_RESPONSE", reqConfig, null, {
    status,
    statusText: "Status",
    headers: options?.headers ?? {},
    data: options?.data ?? {},
    config: reqConfig,
  } as AxiosResponse);

function Probe({
  queryKey,
  queryFn,
  meta,
}: {
  queryKey: string[];
  queryFn: () => Promise<unknown>;
  meta?: Record<string, unknown>;
}) {
  useQuery({
    queryKey,
    queryFn,
    retryDelay: 0,
    meta,
  });
  return null;
}

describe("QueryContext global query client", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does not retry 429 responses and shows a deduplicated rate-limit toast", async () => {
    const qc = createQueryClient();
    const fn1 = vi
      .fn()
      .mockRejectedValue(makeAxiosError(429, { headers: { "Retry-After": "30" } }));
    const fn2 = vi
      .fn()
      .mockRejectedValue(makeAxiosError(429, { headers: { "Retry-After": "30" } }));

    render(
      <QueryClientProvider client={qc}>
        <Probe queryKey={["q1"]} queryFn={fn1} />
        <Probe queryKey={["q2"]} queryFn={fn2} />
      </QueryClientProvider>
    );

    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
    expect(fn1).toHaveBeenCalledTimes(1);
    expect(fn2).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(
      "Too many requests — please wait 30 seconds and try again.",
      { id: RATE_LIMIT_TOAST_ID }
    );
  });

  it("does not retry 403 or 404 responses", async () => {
    const qc = createQueryClient();
    const fn404 = vi.fn().mockRejectedValue(makeAxiosError(404));
    const fn403 = vi.fn().mockRejectedValue(makeAxiosError(403));

    render(
      <QueryClientProvider client={qc}>
        <Probe queryKey={["q404"]} queryFn={fn404} />
        <Probe queryKey={["q403"]} queryFn={fn403} />
      </QueryClientProvider>
    );

    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
    expect(fn404).toHaveBeenCalledTimes(1);
    expect(fn403).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith("Failed to load data");
  });

  it("retries 500 responses once before showing Failed to load data", async () => {
    const qc = createQueryClient();
    const fn500 = vi.fn().mockRejectedValue(makeAxiosError(500));

    render(
      <QueryClientProvider client={qc}>
        <Probe queryKey={["q500"]} queryFn={fn500} />
      </QueryClientProvider>
    );

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Failed to load data"));
    expect(fn500).toHaveBeenCalledTimes(2);
  });

  it("is silent about a 403 only, for a page that explains the refusal itself", async () => {
    const qc = createQueryClient();
    const fn403 = vi.fn().mockRejectedValue(makeAxiosError(403));
    const fn500 = vi.fn().mockRejectedValue(makeAxiosError(500));
    const meta = { silentForbidden: true };

    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <Probe queryKey={["refused"]} queryFn={fn403} meta={meta} />
      </QueryClientProvider>
    );
    await waitFor(() => expect(qc.getQueryState(["refused"])?.status).toBe("error"));
    expect(toast.error).not.toHaveBeenCalled();

    rerender(
      <QueryClientProvider client={qc}>
        <Probe queryKey={["broken"]} queryFn={fn500} meta={meta} />
      </QueryClientProvider>
    );
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Failed to load data"));
  });

  it("suppresses global toast for silentError queries and maintenance 503", async () => {
    const qc = createQueryClient();
    const fnSilent = vi.fn().mockRejectedValue(makeAxiosError(429));
    const fnMaint = vi
      .fn()
      .mockRejectedValue(makeAxiosError(503, { data: { code: "maintenance" } }));

    render(
      <QueryClientProvider client={qc}>
        <Probe queryKey={["silent"]} queryFn={fnSilent} meta={{ silentError: true }} />
        <Probe queryKey={["maint"]} queryFn={fnMaint} />
      </QueryClientProvider>
    );

    await waitFor(() => expect(fnSilent).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(fnMaint).toHaveBeenCalledTimes(1));
    expect(toast.error).not.toHaveBeenCalled();
  });
});
