import api from "@/lib/api";
import { normalizeList } from "@/lib/api-utils";
import type { PaginatedResponse } from "@/types";

const MAX_PAGES = 200;

/**
 * Every row of a DRF page-number list. For screens with no pager of their own:
 * reading page one only would hide everything after the first 50 rows.
 */
export const listAllPages = async <T>(path: string, params?: object): Promise<T[]> => {
  const rows: T[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const { data } = await api.get<T[] | PaginatedResponse<T>>(path, {
      params: page === 1 ? params : { ...params, page },
    });
    rows.push(...normalizeList(data));
    if (Array.isArray(data) || !data.next) return rows;
  }
  throw new Error(`${path} has too many pages to load at once`);
};
