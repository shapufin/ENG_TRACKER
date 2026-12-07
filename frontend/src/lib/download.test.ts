import { describe, expect, it, vi } from "vitest";
import { paginatedFetchAll } from "./download";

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
