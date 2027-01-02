import { getErrorStatus } from "./api";

/**
 * A refusal must replace any previously visible rows in the query cache.
 * Throwing instead would retain those rows through a later network error.
 * Null means access denied, an empty array means a successful empty result.
 */
export function replaceForbiddenData(error: unknown): null {
  if (getErrorStatus(error) === 403) return null;
  throw error;
}
