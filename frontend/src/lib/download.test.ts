import { describe, expect, it, vi } from "vitest";
import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from "axios";
import { exportErrorMessage, paginatedFetchAll, parseFilenameFromDisposition } from "./download";

describe("parseFilenameFromDisposition", () => {
  it.each([
    ['attachment; filename="Team chart.png"', "Team chart.png"],
    ["attachment; filename=plain.csv; size=3", "plain.csv"],
    ["attachment; filename*=UTF-8''%C3%87ek.pdf", "Çek.pdf"],
    ["attachment; filename=\"ek.pdf\"; filename*=utf-8''%C3%87ek.pdf", "Çek.pdf"],
    ["attachment; filename=\"ek.pdf\"; filename*=UTF-8''%E0%A4%A", "ek.pdf"],
    ["attachment", "fallback.pdf"],
    [undefined, "fallback.pdf"],
  ])("%s", (header, name) => {
    expect(parseFilenameFromDisposition(header, "fallback.pdf")).toBe(name);
  });
});

describe("exportErrorMessage", () => {
  const failed = (code: string, status?: number, data?: unknown, headers = {}) => {
    const config = {} as InternalAxiosRequestConfig;
    const response = status ? ({ status, data, headers, config } as AxiosResponse) : undefined;
    return new AxiosError("Request failed with status code", code, config, null, response);
  };

  it.each([
    [
      "the server's reason",
      failed("ERR_BAD_REQUEST", 403, { detail: "Not your team." }),
      "Not your team.",
    ],
    [
      "the first field error",
      failed("ERR_BAD_REQUEST", 400, { year: ["Pick a year."] }),
      "year: Pick a year.",
    ],
    [
      "a text already written for the reader",
      new Error("PDF service is busy"),
      "PDF service is busy",
    ],
    [
      "the caller's text, never axios wording",
      failed("ERR_BAD_RESPONSE", 500, new Blob(["<html>"])),
      "Fallback.",
    ],
    ["a slow file", failed("ECONNABORTED"), "The file took too long to prepare. Please try again."],
    ["no connection", failed("ERR_NETWORK"), "Check your connection and try again."],
  ])("gives %s", (_, error, message) => {
    expect(exportErrorMessage(error, "Fallback.")).toBe(message);
  });

  it("says how long to wait after too many downloads", () => {
    const error = failed("ERR_BAD_REQUEST", 429, { detail: "Throttled" }, { "retry-after": "30" });
    expect(exportErrorMessage(error, "Fallback.")).toContain("wait 30 seconds");
  });
});

describe("paginatedFetchAll", () => {
  it("fails visibly when the page safety limit would return partial data", async () => {
    const getPage = vi.fn().mockResolvedValue({ data: { results: [1], next: "/next" } });
    await expect(paginatedFetchAll(getPage, 1, 2)).rejects.toThrow(
      "Pagination exceeded the maximum of 2 pages"
    );
    expect(getPage).toHaveBeenCalledTimes(2);
  });

  it("returns all results when the final page has no next link", async () => {
    const getPage = vi
      .fn()
      .mockResolvedValueOnce({ data: { results: [1], next: "/next" } })
      .mockResolvedValueOnce({ data: { results: [2], next: null } });
    await expect(paginatedFetchAll(getPage, 1, 2)).resolves.toEqual([1, 2]);
  });
});
