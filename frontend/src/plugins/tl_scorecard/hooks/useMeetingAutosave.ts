import { useEffect, useState, useSyncExternalStore } from "react";
import { getErrorStatus, getRateLimitRetryAfterSeconds } from "@/lib/api";
import { SESSION_DRAFT_PREFIX, signOutCount } from "@/lib/sessionDrafts";
import { staleRow } from "../services/meetingsService";
import type { Attendance, ConfidentialBlock, LiveMeeting } from "../types/meetings";
import { bulletError, bulletsToText, textToBullets } from "./meetingBullets";

const SAVE_DELAY_MS = 800;
const FIRST_RETRY_MS = 5_000;
const LAST_RETRY_MS = 60_000;

type Row = { revision: number };
type Body = Record<string, unknown>;

/** How the inputs of a page map to a row of the server. */
interface FieldMap<R extends Row> {
  /** The value as its input shows it. */
  read: (row: R, field: string) => unknown;
  /** The request body for the changed fields, without the revision. */
  body: (changes: Body) => Body;
  /** False keeps a value on the page and out of the request, so it cannot block the others. */
  canSend?: (field: string, value: unknown) => boolean;
  /** Never kept in the browser, even when a `storageKey` is given. */
  confidential?: true;
}

/** `sections.*` is the text of the box, one line per bullet. */
export type MeetingFields = {
  frequency: LiveMeeting["frequency"];
  pm_note: string;
  onboarding_discussed: boolean;
  [section: `sections.${string}`]: string;
  [detail: `details.${string}`]: string | number | null;
  [person: `attendance.${number}`]: Attendance;
};
export type ConfidentialFields = Omit<ConfidentialBlock, "revision">;

/** "sections.workload" gives ["sections", "workload"]. */
const split = (field: string) => field.split(".", 2) as [string, string | undefined];

export const meetingFields: FieldMap<LiveMeeting> = {
  read: (row, field) => {
    const [group, key] = split(field);
    if (key === undefined) return row[group as keyof LiveMeeting];
    if (group === "sections") return bulletsToText(row.sections[key] ?? []);
    if (group === "details") return row.details[key as keyof LiveMeeting["details"]];
    const person = row.attendees.find((attendee) => attendee.user === Number(key));
    return { attended: person?.attended ?? null, absence_reason: person?.absence_reason ?? "" };
  },
  body: (changes) => {
    const body: Body = {};
    const attendance: Body[] = [];
    for (const [field, value] of Object.entries(changes)) {
      const [group, key] = split(field);
      if (key === undefined) body[group] = value;
      else if (group === "attendance")
        attendance.push({ user: Number(key), ...(value as Attendance) });
      else {
        const sent = group === "sections" ? textToBullets(value as string) : value;
        body[group] = { ...(body[group] as Body | undefined), [key]: sent };
      }
    }
    return attendance.length ? { ...body, attendance } : body;
  },
  canSend: (field, value) =>
    !field.startsWith("sections.") || bulletError(value as string) === null,
};

export const confidentialFields: FieldMap<ConfidentialBlock> = {
  read: (row, field) => row[field as keyof ConfidentialBlock],
  body: (changes) => changes,
  confidential: true,
};

export type AutosaveStatus =
  | "idle"
  | "unsaved"
  | "saving"
  | "saved"
  /** No answer; it tries again by itself. */
  | "offline"
  /** The server is busy or closed; it tries again by itself. */
  | "retrying"
  /** Refused; it waits for the next change or `flush`. */
  | "failed"
  | "conflict";

interface Options<R extends Row> {
  row: R;
  fields: FieldMap<R>;
  save: (body: Body & Row) => Promise<R>;
  /** Keeps unsaved text in the session storage for a reload. Ignored for confidential fields. */
  storageKey?: string;
}

interface Entry {
  value: unknown;
  /** Being typed: shown exactly as typed until the field is left. */
  active: boolean;
  /** Also changed elsewhere; not sent until the user chooses. */
  conflict: boolean;
  /** Sent without an answer, so perhaps stored. A row that holds one of them is our own save. */
  sent: string[];
  /** Last accepted. The server may store it a little differently; it is not sent again. */
  accepted?: string;
  /** Part of a refused request: goes alone, to find which value the server does not take. */
  alone?: boolean;
  /** The value the server refused. It waits for another value or `flush`; other fields still save. */
  refused?: { sending: string; error: unknown };
}

type StoredCopy = Record<string, { value: unknown; base: string | null; sent: string[] }>;

interface Snapshot {
  status: AutosaveStatus;
  savedAt: Date | null;
  error: unknown;
  conflicts: { field: string; mine: unknown; theirs: unknown }[];
  /** The fields whose value the server did not take, with its answer. */
  refused: Record<string, unknown>;
  value: (field: string) => unknown;
}

/** The server said no, so the same request would fail again. Everything else is worth a retry. */
const isRefusal = (failure: unknown) => {
  const code = getErrorStatus(failure);
  return code !== null && code >= 400 && code < 500 && code !== 408 && code !== 429;
};

function createAutosave<R extends Row>({ row: firstRow, fields, save, storageKey }: Options<R>) {
  const copyKey =
    storageKey && !fields.confidential ? `${SESSION_DRAFT_PREFIX}${storageKey}` : undefined;
  const session = signOutCount();
  const entries = new Map<string, Entry>();
  const listeners = new Set<() => void>();
  let row = firstRow;
  let phase: "idle" | "saving" | "offline" | "retrying" | "failed" = "idle";
  let savedAt: Date | null = null;
  let error: unknown = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let retryMs = FIRST_RETRY_MS;
  let running: Promise<void> | null = null;
  let again = false;
  let mounted = false;
  let discarded = false;
  let copy: string | null = null;

  /** Two values that would be stored alike are the same: outer spaces and blank lines do not count. */
  const norm = (field: string, value: unknown) =>
    JSON.stringify(fields.body({ [field]: value }), (_key, part: unknown) =>
      typeof part === "string" ? part.trim() : part
    );
  const onServer = (field: string) => norm(field, fields.read(row, field));
  const isUnsaved = (field: string, entry: Entry) => {
    const mine = norm(field, entry.value);
    if (entry.conflict || entry.sent.some((sent) => sent !== mine)) return true;
    return mine !== onServer(field) && mine !== entry.accepted;
  };
  const hasUnsaved = () => [...entries].some(([field, entry]) => isUnsaved(field, entry));

  const isRefused = (field: string, entry: Entry) =>
    entry.refused?.sending === norm(field, entry.value) && isUnsaved(field, entry);
  const firstRefused = () => [...entries].find(([field, entry]) => isRefused(field, entry))?.[1];

  const storeCopy = () => {
    if (!copyKey) return;
    const unsaved: StoredCopy = {};
    for (const [field, entry] of entries) {
      if (!isUnsaved(field, entry)) continue;
      const base = entry.conflict ? null : onServer(field);
      unsaved[field] = { value: entry.value, base, sent: entry.sent };
    }
    try {
      if (Object.keys(unsaved).length === 0) {
        // Only our own copy: the page may be open again already, with newer text.
        if (copy !== null && sessionStorage.getItem(copyKey) === copy) {
          sessionStorage.removeItem(copyKey);
        }
        copy = null;
      } else if (mounted && session === signOutCount()) {
        // Not once the page is gone or the user signed out: it has just been cleared.
        copy = JSON.stringify(unsaved);
        sessionStorage.setItem(copyKey, copy);
      }
    } catch {
      // Full or blocked storage: the text is still on the page and still saved to the server.
    }
  };

  const restoreCopy = () => {
    if (!copyKey) return;
    try {
      copy = sessionStorage.getItem(copyKey);
      const stored = JSON.parse(copy ?? "{}") as StoredCopy;
      for (const [field, { value, base, sent }] of Object.entries(stored)) {
        const theirs = onServer(field);
        const conflict = ![norm(field, value), base, ...sent].includes(theirs);
        entries.set(field, { value, active: false, conflict, sent });
      }
    } catch {
      entries.clear(); // not readable, so there is nothing to bring back
    }
  };

  const status = (): AutosaveStatus => {
    if ([...entries.values()].some((entry) => entry.conflict)) return "conflict";
    if (phase !== "idle") return phase;
    if (firstRefused()) return "failed";
    if (hasUnsaved()) return "unsaved";
    return savedAt ? "saved" : "idle";
  };

  const value = (field: string) => {
    const entry = entries.get(field);
    return entry ? entry.value : fields.read(row, field);
  };

  const takeSnapshot = (): Snapshot => ({
    status: status(),
    savedAt,
    error: error ?? firstRefused()?.refused?.error ?? null,
    conflicts: [...entries]
      .filter(([, entry]) => entry.conflict)
      .map(([field, entry]) => ({ field, mine: entry.value, theirs: fields.read(row, field) })),
    refused: Object.fromEntries(
      [...entries]
        .filter(([field, entry]) => isRefused(field, entry))
        .map(([field, entry]) => [field, entry.refused!.error])
    ),
    value,
  });

  const publish = () => {
    for (const [field, entry] of entries) {
      if (!entry.active && !isUnsaved(field, entry)) entries.delete(field);
    }
    storeCopy();
    snapshot = takeSnapshot();
    listeners.forEach((listener) => listener());
  };

  /** Take a newer row. Other fields merge; a field changed on both sides waits for the user. */
  const adopt = (next: R) => {
    if (next === row || next.revision < row.revision) return;
    const before = new Map([...entries.keys()].map((field) => [field, onServer(field)]));
    row = next;
    for (const [field, entry] of entries) {
      const theirs = onServer(field);
      if (theirs !== before.get(field)) entry.accepted = undefined; // no longer what is stored
      const known = [before.get(field), norm(field, entry.value), ...entry.sent];
      if (!known.includes(theirs)) entry.conflict = true;
    }
    publish();
  };

  const schedule = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => void run(), ms);
  };

  /** The request failed for now: keep the text and try again later, by itself. */
  const retryLater = (failure: unknown) => {
    phase = getErrorStatus(failure) === null ? "offline" : "retrying";
    const asked = getRateLimitRetryAfterSeconds(failure);
    if (mounted) schedule(asked === null ? retryMs : asked * 1000);
    retryMs = Math.min(retryMs * 2, LAST_RETRY_MS);
  };

  const onFailure = (failure: unknown, sentRevision: number) => {
    const current = staleRow<R>(failure);
    if (current && current.revision !== sentRevision) {
      phase = "idle";
      adopt(current);
      for (const entry of entries.values()) entry.sent = []; // this row says what was stored
      again = true; // what did not clash goes at once, with the new revision
      return;
    }
    error = failure;
    if (isRefusal(failure)) {
      phase = "failed";
    } else {
      retryLater(failure);
      again = false;
    }
  };

  const sendOnce = async () => {
    const ready = [...entries].filter(
      ([field, entry]) =>
        !entry.conflict &&
        isUnsaved(field, entry) &&
        !isRefused(field, entry) &&
        (fields.canSend?.(field, entry.value) ?? true)
    );
    const single = ready.find(([, entry]) => entry.alone);
    const batch = (single ? [single] : ready).map(([field, entry]) => ({
      field,
      entry,
      sending: norm(field, entry.value),
      earlier: entry.sent,
    }));
    if (batch.length === 0) {
      phase = "idle";
      error = null;
      return;
    }
    const changes = Object.fromEntries(batch.map(({ field, entry }) => [field, entry.value]));
    for (const { entry, sending } of batch) entry.sent = [...new Set([...entry.sent, sending])];
    const { revision } = row;
    phase = "saving";
    publish();
    try {
      const next = await save({ ...fields.body(changes), revision });
      if (discarded) return;
      if (next.revision >= row.revision) row = next;
      for (const { entry, sending } of batch) {
        entry.accepted = sending;
        entry.sent = [];
        entry.alone = false;
      }
      if (single) again = true; // the others are still waiting
      phase = "idle";
      error = null;
      savedAt = new Date();
      retryMs = FIRST_RETRY_MS;
    } catch (failure) {
      if (discarded) return;
      // A refusal is an answer: this attempt was not stored.
      if (isRefusal(failure)) for (const { entry, earlier } of batch) entry.sent = earlier;
      if (getErrorStatus(failure) === 400) {
        // One bad value refuses the whole request, so try each field by itself.
        for (const { entry, sending } of batch) {
          entry.alone = batch.length > 1;
          if (!entry.alone) entry.refused = { sending, error: failure };
        }
        phase = "idle";
        again = true;
        return;
      }
      onFailure(failure, revision);
    }
  };

  const loop = async () => {
    await Promise.resolve(); // so that `running` is set before this ends
    try {
      while (again && !discarded) {
        again = false;
        await sendOnce();
      }
    } finally {
      running = null;
      if (!discarded) publish();
    }
  };

  /** Send now. During a request it waits for that one: there is never more than one. */
  const run = (): Promise<void> => {
    clearTimeout(timer);
    again = true;
    running ??= loop();
    return running;
  };

  let snapshot: Snapshot;
  restoreCopy();
  snapshot = takeSnapshot();

  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    adopt,
    connect: () => {
      mounted = true;
      const onOnline = () => {
        if (hasUnsaved()) void run();
      };
      window.addEventListener("online", onOnline);
      if (hasUnsaved()) schedule(SAVE_DELAY_MS);
      return () => {
        window.removeEventListener("online", onOnline);
        mounted = false;
        clearTimeout(timer);
        if (!discarded && hasUnsaved()) void run();
      };
    },
    actions: {
      change: (field: string, next: unknown) => {
        if (discarded) return;
        const entry = entries.get(field);
        // In place: a request that is under way holds this entry too.
        if (entry) Object.assign(entry, { value: next, active: true });
        else entries.set(field, { value: next, active: true, conflict: false, sent: [] });
        if (phase === "failed") phase = "idle";
        schedule(SAVE_DELAY_MS);
        publish();
      },
      /** The field lost the focus. */
      leave: (field: string) => {
        const entry = entries.get(field);
        if (!entry) return;
        entry.active = false;
        publish();
        if (hasUnsaved()) void run();
      },
      resolve: (field: string, choice: "mine" | "theirs") => {
        const entry = entries.get(field);
        if (!entry) return;
        if (choice === "theirs") entries.delete(field);
        else
          entries.set(field, {
            value: entry.value,
            active: entry.active,
            conflict: false,
            sent: [],
          });
        publish();
        void run();
      },
      /** Save everything now. False when something is still not on the server. */
      flush: async (): Promise<boolean> => {
        for (const entry of entries.values()) entry.refused = undefined; // ask once more
        await run();
        return !hasUnsaved();
      },
      /** The meeting was deleted: forget the text and send nothing more. */
      discard: () => {
        discarded = true;
        clearTimeout(timer);
        entries.clear();
        phase = "idle";
        publish();
      },
    },
  };
}

/**
 * Saves a meeting, or its confidential block, while it is written.
 *
 * `row` starts it and later only updates it. `fields`, `save` and `storageKey` are read once, so
 * give the component a `key` per meeting. `save` may also put its answer in the query cache.
 */
export function useMeetingAutosave<R extends Row, F extends object>(options: Options<R>) {
  const [store] = useState(() => createAutosave(options));
  const { row } = options;
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  useEffect(() => store.connect(), [store]);
  useEffect(() => store.adopt(row), [store, row]);
  return { ...snapshot, ...store.actions } as Omit<Snapshot, "value"> &
    Omit<typeof store.actions, "change" | "leave" | "resolve"> & {
      value: <K extends keyof F>(field: K) => F[K];
      change: <K extends keyof F>(field: K, value: F[K]) => void;
      leave: (field: keyof F) => void;
      resolve: (field: keyof F, choice: "mine" | "theirs") => void;
    };
}
