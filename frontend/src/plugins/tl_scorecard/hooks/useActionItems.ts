import { useLayoutEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getErrorStatus } from "@/lib/api";
import { errorMessage } from "../components/records/errorMessage";
import { meetingKey } from "../components/meetings/meetingMeta";
import { meetingsService, staleRow } from "../services/meetingsService";
import type {
  ActionItem,
  LiveMeeting,
  ReviewOutcome,
  UpdateActionItemPayload,
} from "../types/meetings";

type Changes = Omit<UpdateActionItemPayload, "revision">;
export interface ReviewDraft {
  outcome: ReviewOutcome;
  reason: string;
}
/** The key of the empty row in `errors`. */
export const NEW_ITEM = 0;

/**
 * The action items of one meeting. Each is a row of its own with its own revision, so they are not
 * part of the autosave. Writes go one after another; the words stay on the page when one fails.
 */
export function useActionItems(meeting: LiveMeeting) {
  const client = useQueryClient();
  const key = meetingKey(meeting.id);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  /** The writes without an answer yet. The state is the same number, for the page. */
  const underWay = useRef(new Set<Promise<boolean>>());
  const [waiting, setWaiting] = useState(0);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [errors, setErrors] = useState<Record<number, string>>({});
  const [newText, setNewText] = useState("");
  /** A review chosen that still needs its reason saved. */
  const [reviews, setReviews] = useState<Record<number, ReviewDraft>>({});
  /** A new action sent without an answer, so perhaps stored, and the actions there before it. */
  const unanswered = useRef<{ text: string; known: Set<number> } | null>(null);

  const without = <T>(all: Record<number, T>, id: number) =>
    Object.fromEntries(Object.entries(all).filter(([each]) => Number(each) !== id));

  const store = async (change: (items: ActionItem[]) => ActionItem[]) => {
    // A refresh under way may have been read before this write.
    await client.cancelQueries({ queryKey: key });
    client.setQueryData<LiveMeeting>(
      key,
      (old) => old && { ...old, action_items: change(old.action_items) }
    );
  };
  const replace = (row: ActionItem) =>
    // A task write does not repeat what the meeting found about the task.
    store((items) => items.map((item) => (item.id === row.id ? { ...item, ...row } : item)));

  /** One write at a time. False when it was refused; the reason is then in `errors`. */
  const write = (id: number, send: () => Promise<void>): Promise<boolean> => {
    const run = queue.current.then(async () => {
      try {
        await send();
        setErrors((all) => without(all, id));
        return true;
      } catch (error) {
        const current = staleRow<ActionItem>(error);
        if (current) await replace(current);
        setErrors((all) => ({
          ...all,
          [id]: current
            ? "This was changed somewhere else. Check it and try again."
            : errorMessage(error, "Not saved. Check your connection and try again."),
        }));
        return false;
      } finally {
        // Whether the readers have an older text can change with every item.
        void client.invalidateQueries({ queryKey: key });
      }
    });
    queue.current = run;
    underWay.current.add(run);
    setWaiting(underWay.current.size);
    void run.then(() => {
      underWay.current.delete(run);
      setWaiting(underWay.current.size);
    });
    return run;
  };

  const find = (id: number) =>
    client.getQueryData<LiveMeeting>(key)?.action_items.find((item) => item.id === id);
  const newest = (id: number) => find(id)!;

  const update = (id: number, changes: Changes) =>
    write(id, async () => {
      await replace(
        await meetingsService.updateItem(id, { revision: newest(id).revision, ...changes })
      );
    });

  const saveText = async (id: number): Promise<boolean> => {
    const typed = drafts[id];
    if (typed === undefined) return true;
    const text = typed.trim();
    const item = find(id);
    if (!item || item.status === "closed") {
      // Its box is gone, so the words go where they can be read and saved.
      setDrafts((all) => without(all, id));
      if (text === "" || text === item?.text) return true;
      setNewText((other) => (other ? `${text}\n${other}` : text));
      setErrors((all) => ({
        ...without(all, id),
        [NEW_ITEM]:
          "The task you were editing was finished or deleted somewhere else. Your words are here: add them as a new task or clear them.",
      }));
      return false;
    }
    if (text === "") {
      setErrors((all) => ({ ...all, [id]: "Write what has to be done, or delete the task." }));
      return false;
    }
    if (text !== item.text && !(await update(id, { text }))) return false;
    // Unless more was typed meanwhile.
    setDrafts((all) => (all[id] === typed ? without(all, id) : all));
    return true;
  };

  const review = async (id: number, outcome: ReviewOutcome, reason = ""): Promise<boolean> => {
    if (outcome !== "done" && !reason.trim()) {
      setReviews((all) => ({ ...all, [id]: { outcome, reason } }));
      return false;
    }
    const saved = await write(id, async () => {
      const row = await meetingsService.reviewItem(meeting.id, id, {
        revision: newest(id).revision,
        outcome,
        reason: reason.trim(),
      });
      await store(() => row.action_items);
    });
    if (saved) setReviews((all) => without(all, id));
    return saved;
  };

  const list = (row: ActionItem) =>
    store((items) => [...items.filter((item) => item.id !== row.id), row]);

  /** Whether the server has the unanswered action after all; then it is listed. */
  const wasStored = async (): Promise<boolean> => {
    const { text, known } = unanswered.current!;
    const { action_items } = await meetingsService.get(meeting.id);
    const row = action_items.find((item) => item.text === text && !known.has(item.id));
    if (!row) return false;
    unanswered.current = null;
    await list(row);
    return true;
  };

  const createOnce = async (text: string) => {
    // Sent before: a second create would list the same action twice.
    if (unanswered.current?.text !== text) unanswered.current = null;
    else if (await wasStored()) return;
    const known =
      unanswered.current?.known ??
      new Set(client.getQueryData<LiveMeeting>(key)?.action_items.map((item) => item.id));
    try {
      const row = await meetingsService.createItem({ meeting: meeting.id, text });
      unanswered.current = null;
      await list(row);
    } catch (error) {
      const status = getErrorStatus(error);
      if (status !== null && status < 500) throw error; // a clear no
      unanswered.current = { text, known };
      if (!(await wasStored().catch(() => false))) throw error;
    }
  };

  const add = async (): Promise<boolean> => {
    const text = newText.trim();
    if (!text) return true;
    setNewText("");
    const saved = await write(NEW_ITEM, () => createOnce(text));
    if (!saved) setNewText((typed) => (typed ? `${text}\n${typed}` : text));
    return saved;
  };

  const actions = {
    review,
    draftReview: (id: number, draft: ReviewDraft | null) =>
      setReviews((all) => (draft ? { ...all, [id]: draft } : without(all, id))),
    update,
    saveText,
    setText: (id: number, text: string) => setDrafts((all) => ({ ...all, [id]: text })),
    close: (id: number) =>
      write(id, async () => {
        await replace(await meetingsService.closeItem(id, newest(id).revision, meeting.id));
      }),
    reopen: (id: number) =>
      write(id, async () => {
        await replace(await meetingsService.reopenItem(id, newest(id).revision));
      }),
  };
  const latest = useRef(actions);
  useLayoutEffect(() => {
    latest.current = actions;
  });
  /** The same functions at every render, so typing in one place does not draw every row again. */
  const [rowActions] = useState<typeof actions>(() => ({
    review: (...args) => latest.current.review(...args),
    draftReview: (...args) => latest.current.draftReview(...args),
    update: (...args) => latest.current.update(...args),
    saveText: (...args) => latest.current.saveText(...args),
    setText: (...args) => latest.current.setText(...args),
    close: (...args) => latest.current.close(...args),
    reopen: (...args) => latest.current.reopen(...args),
  }));

  return {
    errors,
    newText,
    setNewText,
    add,
    rowActions,
    reviews,
    textOf: (item: ActionItem) => drafts[item.id] ?? item.text,
    remove: async (id: number) => {
      const removed = await write(id, async () => {
        await meetingsService.deleteItem(id);
        await store((items) => items.filter((item) => item.id !== id));
      });
      if (removed) setDrafts((all) => without(all, id));
      return removed;
    },
    /** Words on the page that are not on the server. */
    unsaved:
      newText.trim() !== "" ||
      Object.keys(drafts).length > 0 ||
      Object.keys(reviews).length > 0 ||
      waiting > 0,
    /** Save every word and wait for the writes under way. False when one of them failed. */
    flush: async (): Promise<boolean> => {
      const before = [...underWay.current];
      const typed = [
        ...Object.keys(drafts).map(Number).map(saveText),
        ...Object.entries(reviews).map(([id, draft]) =>
          review(Number(id), draft.outcome, draft.reason)
        ),
        add(),
      ];
      const saved = await Promise.all([...before, ...typed]);
      return saved.every(Boolean);
    },
  };
}

export type ActionItemsState = ReturnType<typeof useActionItems>;
