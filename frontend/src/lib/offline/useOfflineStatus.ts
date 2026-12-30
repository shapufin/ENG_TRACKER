/**
 * useOfflineStatus — React hook that tracks online/offline state
 * and the count of pending offline mutations.
 *
 * Usage:
 *   const { isOnline, pendingCount } = useOfflineStatus();
 *
 * The hook re-renders when:
 * - Browser goes online/offline
 * - A mutation is enqueued while offline
 * - The queue is flushed (pendingCount drops to 0)
 */

import { useState, useEffect, useCallback } from "react";
import {
  isOnline,
  getQueueCount,
  onConnectivityChange,
  flushQueue,
  migrateLegacyQueue,
} from "./offlineQueue";
import { toast } from "sonner";
import { extractApiErrorMessage } from "@/lib/apiFormError";
import { hasStaleOfflineData } from "./offlineApiCache";
import { API_BASE_URL } from "@/lib/constants";
import { getFreshAccessToken } from "@/lib/api";

const API_BASE = API_BASE_URL;

// The access token lives in memory only (never localStorage), so replay asks api.ts for it.
export async function fetchQueuedMutation(url: string, options: RequestInit): Promise<Response> {
  const token = await getFreshAccessToken();
  return fetch(API_BASE + url, {
    ...options,
    credentials: "include",
    headers: {
      ...(options.headers || {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
}

/** Replays the queue; an entry the server refused is gone from it, so say which one and why. */
async function flushAndReport(): Promise<void> {
  const { rejected } = await flushQueue(fetchQueuedMutation);
  for (const { item, data } of rejected) {
    const body = item.body as { date?: string; start_date?: string } | null;
    const day = body?.date ?? body?.start_date;
    const reason = extractApiErrorMessage({ response: { data } }, "The server refused it.");
    toast.error(`${item.description}${day ? ` for ${day}` : ""} was not saved`, {
      description: `${reason} Please enter it again.`,
      duration: Infinity,
      closeButton: true,
    });
  }
}

export interface OfflineStatus {
  isOnline: boolean;
  pendingCount: number;
  isFlushing: boolean;
  hasStaleData: boolean;
  flush: () => Promise<void>;
}

export function useOfflineStatus(): OfflineStatus {
  const [online, setOnline] = useState(isOnline());
  const [pendingCount, setPendingCount] = useState(getQueueCount());
  const [hasStaleData, setHasStaleData] = useState(hasStaleOfflineData());

  useEffect(() => {
    migrateLegacyQueue();
  }, []);
  const [isFlushing, setIsFlushing] = useState(false);

  const updateCount = useCallback(() => {
    setPendingCount(getQueueCount());
    setHasStaleData(hasStaleOfflineData());
  }, []);

  useEffect(() => {
    const unsub = onConnectivityChange((isConnected) => {
      setOnline(isConnected);
      if (isConnected) {
        // Auto-flush when coming back online
        setIsFlushing(true);
        flushAndReport().finally(() => {
          setIsFlushing(false);
          updateCount();
        });
      }
    });

    // Also poll queue count every 2s (covers enqueue from other tabs)
    const interval = setInterval(updateCount, 2000);

    return () => {
      unsub();
      clearInterval(interval);
    };
  }, [updateCount]);

  const flush = useCallback(async () => {
    setIsFlushing(true);
    try {
      await flushAndReport();
    } finally {
      setIsFlushing(false);
      updateCount();
    }
  }, [updateCount]);

  return {
    isOnline: online,
    pendingCount,
    isFlushing,
    hasStaleData,
    flush,
  };
}
