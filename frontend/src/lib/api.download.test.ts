import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from "axios";
import api, { isMaintenanceError } from "./api";

const originalAdapter = api.defaults.adapter;

const jsonBlob = (body: object) => {
  const text = JSON.stringify(body);
  const blob = new Blob([text], { type: "application/json" });
  Object.defineProperty(blob, "text", { value: async () => text });
  return blob;
};

/** The server refuses; `responseType: "blob"` makes even a JSON refusal arrive as a Blob. */
const refuse = (status: number, body: unknown) => {
  api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    const response = { status, statusText: "", data: body, headers: {}, config } as AxiosResponse;
    throw new AxiosError("Request failed", "ERR_BAD_RESPONSE", config, null, response);
  };
};

beforeEach(() => localStorage.clear());
afterEach(() => {
  api.defaults.adapter = originalAdapter;
});

describe("file downloads through the shared client", () => {
  it("get two minutes, and a caller's own limit wins", async () => {
    const seen: (number | undefined)[] = [];
    api.defaults.adapter = async (config) => {
      seen.push(config.timeout);
      return { status: 200, statusText: "OK", data: null, headers: {}, config };
    };
    await api.get("/reports/export-leave/", { responseType: "blob" });
    await api.get("/reports/export-leave/", { responseType: "blob", timeout: 300_000 });
    await api.get("/reports/summary/");
    expect(seen).toEqual([120_000, 300_000, 10_000]);
  });

  it("hand the caller the server's own answer when they fail", async () => {
    refuse(400, jsonBlob({ detail: "Too many rows." }));
    await expect(api.get("/x/", { responseType: "blob" })).rejects.toMatchObject({
      response: { status: 400, data: { detail: "Too many rows." } },
    });
  });

  it("leave a body that is not JSON as it is", async () => {
    const html = new Blob(["<h1>Bad gateway</h1>"]);
    refuse(502, html);
    await expect(api.get("/x/", { responseType: "blob" })).rejects.toMatchObject({
      response: { data: html },
    });
  });

  it("show the maintenance screen, like every other request", async () => {
    refuse(503, jsonBlob({ detail: "closed", code: "maintenance" }));
    const onMaintenance = vi.fn();
    window.addEventListener("maintenance:active", onMaintenance);
    const error = await api.get("/x/", { responseType: "blob" }).catch((e: unknown) => e);
    window.removeEventListener("maintenance:active", onMaintenance);
    expect(isMaintenanceError(error)).toBe(true);
    expect(onMaintenance).toHaveBeenCalledOnce();
  });
});
