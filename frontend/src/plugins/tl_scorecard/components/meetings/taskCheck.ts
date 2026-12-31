import type { ActionItem } from "../../types/meetings";

/** A carried task the server still has no answer for: sharing waits for it. */
export const unchecked = (item: ActionItem) => item.review?.outcome === "pending";

/** Takes the reader to the check of a task: the reason box when that is what is missing. */
export function goToCheck(id: number) {
  const check = document.querySelector<HTMLElement>(`[data-task-check="${id}"]`);
  const target = check?.querySelector<HTMLElement>("textarea") ?? check?.querySelector("button");
  // jsdom has no scrollIntoView
  target?.scrollIntoView?.({ block: "center" });
  target?.focus({ preventScroll: true });
}
