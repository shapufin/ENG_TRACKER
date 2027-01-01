import { clearSessionDrafts } from "../sessionDrafts";
import { clearOfflineApiCache } from "./offlineApiCache";

/**
 * Offline Mutation Queue
 *
 * When the user submits a form (overtime, standby, leave) while offline,
 * the mutation is saved to localStorage. When connectivity returns,
 * the queue is flushed — each pending mutation is replayed in order.
 *
 * This is a frontend-only utility. No backend changes needed.
 * The queue is per-user (keyed by user ID) to avoid cross-user leakage.
 */

export interface QueuedMutation {
  id: string;
  url: string;
  method: "POST" | "PUT" | "PATCH" | "DELETE";
  body: unknown;
  headers: Record<string, string>;
  timestamp: number;
  description: string;
  userId?: string;
  idempotencyKey?: string;
}

export interface RejectedMutation {
  item: QueuedMutation;
  /** The error body the server answered with, if it was JSON. */
  data: unknown;
}

function getUserScope(): string {
  try {
    const stored = localStorage.getItem("user");
    const user = stored ? JSON.parse(stored) : null;
    return user?.id != null ? String(user.id) : "anonymous";
  } catch {
    return "anonymous";
  }
}

function queueKey(userId = getUserScope()): string {
  return `${QUEUE_KEY_PREFIX}${userId}`;
}

function writeQueue(queue: QueuedMutation[], userId = getUserScope()): void {
  try {
    localStorage.setItem(queueKey(userId), JSON.stringify(queue));
  } catch {
    throw new Error("Offline storage is full. Reconnect before submitting more changes.");
  }
}

const QUEUE_KEY_PREFIX = "engtracker:offline-queue:v2:";
const LEGACY_QUEUE_KEY = "engtracker:offline-queue";
const MAX_QUEUE_SIZE = 50;
const FLUSH_LOCK_TTL = 30_000;

export class OfflineQueuedError extends Error {
  constructor(description: string) {
    super(`${description} was saved and will sync when you are online.`);
    this.name = "OfflineQueuedError";
  }
}

function isNetworkFailure(error: unknown): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  if (error instanceof TypeError) return true;
  if (typeof error !== "object" || error === null) return false;

  const candidate = error as { response?: unknown; request?: unknown; code?: string };
  return (
    candidate.code === "ERR_NETWORK" ||
    candidate.code === "ERR_CANCELED" ||
    ("response" in candidate && candidate.response == null) ||
    ("request" in candidate && candidate.request != null && !candidate.response)
  );
}

/**
 * Read all queued mutations.
 */
export function getQueue(userId = getUserScope()): QueuedMutation[] {
  try {
    const raw = localStorage.getItem(queueKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Get count of pending mutations (for UI badge).
 */
export function getQueueCount(userId = getUserScope()): number {
  return getQueue(userId).length;
}

function newIdempotencyKey(): string {
  return typeof crypto?.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 14)}`;
}

/**
 * Add a mutation to the offline queue.
 * Returns the queued item, or null if the queue is full.
 */
type PendingMutation = Omit<QueuedMutation, "id" | "timestamp">;

export function enqueue(mutation: PendingMutation): QueuedMutation | null {
  return enqueueBatch([mutation], getUserScope());
}

// Write all remaining segments together so a full queue cannot save half a shift.
function enqueueBatch(mutations: PendingMutation[], userId: string): QueuedMutation | null {
  if (userId === "anonymous" || userId !== getUserScope()) return null;
  const queue = getQueue(userId);
  if (queue.length + mutations.length > MAX_QUEUE_SIZE) return null;
  const items = mutations.map((mutation) => ({
    ...mutation,
    userId,
    id: newIdempotencyKey(),
    idempotencyKey: mutation.idempotencyKey ?? newIdempotencyKey(),
    timestamp: Date.now(),
  }));
  writeQueue([...queue, ...items], userId);
  return items[0];
}

/**
 * Remove a mutation from the queue by ID.
 */
export function dequeue(id: string, userId = getUserScope()): void {
  const queue = getQueue(userId).filter((m) => m.id !== id);
  writeQueue(queue, userId);
}

/**
 * Clear the entire queue (e.g., on logout).
 */
export function clearQueue(userId = getUserScope()): void {
  localStorage.removeItem(queueKey(userId));
}

export function migrateLegacyQueue(userId = getUserScope()): void {
  const legacy = localStorage.getItem(LEGACY_QUEUE_KEY);
  if (!legacy || userId === "anonymous") return;
  try {
    const items = JSON.parse(legacy);
    if (Array.isArray(items) && getQueue(userId).length === 0) writeQueue(items, userId);
  } finally {
    localStorage.removeItem(LEGACY_QUEUE_KEY);
  }
}

export function clearOfflineUserData(): void {
  clearQueue();
  clearOfflineApiCache();
  clearSessionDrafts();
  if (typeof navigator !== "undefined" && navigator.serviceWorker?.controller) {
    navigator.serviceWorker.controller.postMessage({ type: "CLEAR_USER_DATA" });
  }
}

function queueMutationOrThrow(
  mutation: PendingMutation,
  remaining: unknown[],
  userId: string
): never {
  const queued = enqueueBatch(
    [
      mutation,
      ...remaining.map((body) => ({ ...mutation, body, idempotencyKey: newIdempotencyKey() })),
    ],
    userId
  );
  if (!queued) {
    throw new Error("Offline queue is full. Reconnect before submitting more changes.");
  }
  throw new OfflineQueuedError(mutation.description);
}

/**
 * `request` must send the key it is given as `Idempotency-Key`: if the server saves the
 * entry but the reply is lost, the replay under the same key returns the saved entry.
 */
export async function requestWithOfflineQueue<T>(
  request: (idempotencyKey: string) => Promise<T>,
  mutation: Omit<QueuedMutation, "id" | "timestamp" | "idempotencyKey">,
  remaining: unknown[] = []
): Promise<T> {
  const userId = getUserScope();
  const idempotencyKey = newIdempotencyKey();
  const queued = { ...mutation, idempotencyKey };
  // Browser offline state is authoritative. Avoid waiting on an Axios
  // request that may hang while the network stack transitions offline.
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    queueMutationOrThrow(queued, remaining, userId);
  }

  try {
    return await request(idempotencyKey);
  } catch (error) {
    // Any failed request without an HTTP response is a transport failure;
    // queue it even when a browser/adapter uses a nonstandard error shape.
    if (
      isNetworkFailure(error) ||
      (typeof error === "object" && error !== null && !(error as { response?: unknown }).response)
    ) {
      queueMutationOrThrow(queued, remaining, userId);
    }
    throw error;
  }
}

/**
 * Check if the browser is online.
 */
export function isOnline(): boolean {
  return navigator.onLine;
}

/**
 * Flush the queue: replay each mutation in order.
 * Stops on first failure (so remaining items stay queued for next attempt).
 * An entry the server refuses (400) would never pass, so it leaves the queue and is
 * returned in `rejected`: the caller must tell the user.
 */
export async function flushQueue(
  fetchFn: (url: string, options: RequestInit) => Promise<Response>
): Promise<{ flushed: number; failed: QueuedMutation | null; rejected: RejectedMutation[] }> {
  const userId = getUserScope();
  const lockKey = `${QUEUE_KEY_PREFIX}${userId}:flush-lock`;
  const existingLock = Number(localStorage.getItem(lockKey) || 0);
  if (existingLock && Date.now() - existingLock < FLUSH_LOCK_TTL) {
    return { flushed: 0, failed: null, rejected: [] };
  }
  localStorage.setItem(lockKey, String(Date.now()));

  const queue = getQueue(userId);
  if (queue.length === 0) {
    localStorage.removeItem(lockKey);
    return { flushed: 0, failed: null, rejected: [] };
  }

  let flushed = 0;
  const rejected: RejectedMutation[] = [];
  try {
    for (const item of queue) {
      try {
        const response = await fetchFn(item.url, {
          method: item.method,
          headers: {
            "Content-Type": "application/json",
            ...(item.idempotencyKey ? { "Idempotency-Key": item.idempotencyKey } : {}),
            ...item.headers,
          },
          body: item.body ? JSON.stringify(item.body) : undefined,
        });

        if (!response.ok && (response.status === 401 || response.status === 403)) {
          return { flushed, failed: item, rejected };
        }
        if (!response.ok && (response.status >= 500 || response.status === 429)) {
          return { flushed, failed: item, rejected };
        }

        dequeue(item.id, item.userId);
        if (response.ok) flushed++;
        else rejected.push({ item, data: await response.json().catch(() => null) });
      } catch {
        return { flushed, failed: item, rejected };
      }
    }

    return { flushed, failed: null, rejected };
  } finally {
    localStorage.removeItem(lockKey);
  }
}

/**
 * Subscribe to online/offline events.
 * Returns an unsubscribe function.
 */
export function onConnectivityChange(callback: (online: boolean) => void): () => void {
  const handleOnline = () => callback(true);
  const handleOffline = () => callback(false);

  window.addEventListener("online", handleOnline);
  window.addEventListener("offline", handleOffline);

  return () => {
    window.removeEventListener("online", handleOnline);
    window.removeEventListener("offline", handleOffline);
  };
}
