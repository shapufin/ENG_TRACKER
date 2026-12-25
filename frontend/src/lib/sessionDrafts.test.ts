import { beforeEach, expect, it } from "vitest";
import { clearOfflineUserData } from "./offline/offlineQueue";
import { SESSION_DRAFT_PREFIX, signOutCount } from "./sessionDrafts";

beforeEach(() => sessionStorage.clear());

it("a sign-out removes every unsaved draft and nothing else", () => {
  sessionStorage.setItem(`${SESSION_DRAFT_PREFIX}meeting-1`, "a");
  sessionStorage.setItem("chunk-reload-at", "1");
  sessionStorage.setItem(`${SESSION_DRAFT_PREFIX}meeting-2`, "b");
  clearOfflineUserData();
  expect({ ...sessionStorage }).toEqual({ "chunk-reload-at": "1" });
});

it("a sign-out in another tab removes the drafts of this tab too", () => {
  sessionStorage.setItem(`${SESSION_DRAFT_PREFIX}meeting-1`, "a");
  const before = signOutCount();
  clearOfflineUserData(); // tells the other tabs through the local storage
  const key = Object.keys(localStorage).find((name) => name.endsWith("signed-out"));
  expect(key).toBeDefined();
  sessionStorage.setItem(`${SESSION_DRAFT_PREFIX}meeting-1`, "b");
  window.dispatchEvent(new StorageEvent("storage", { key: "something-else" }));
  expect(sessionStorage).toHaveLength(1);
  window.dispatchEvent(new StorageEvent("storage", { key }));
  expect(sessionStorage).toHaveLength(0);
  expect(signOutCount()).toBe(before + 2);
});
