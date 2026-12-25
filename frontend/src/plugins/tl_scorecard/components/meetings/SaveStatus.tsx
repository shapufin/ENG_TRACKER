import React, { useState } from "react";
import { AlertTriangle, Check, CloudOff, Loader2, PencilLine, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { touchTarget } from "@/components/ui/controlSurface";
import { toneTextClass } from "@/components/ui/tone";
import { cn } from "@/lib/utils";
import type { AutosaveStatus } from "../../hooks/useMeetingAutosave";
import { errorMessage } from "../records/errorMessage";
import { formatClock } from "./meetingMeta";

interface SaveStatusProps {
  status: AutosaveStatus;
  savedAt: Date | null;
  error: unknown;
  /** The fields the server did not take; `labelOf` gives their names on the page. */
  refused?: Record<string, unknown>;
  labelOf?: (field: string) => string;
  onRetry: () => void;
  /** Leads to the two versions when they are not beside this word. */
  onShowConflict?: () => void;
}

const LOOKS = {
  idle: { icon: Check, text: "Saves as you type", tone: "neutral" },
  unsaved: { icon: PencilLine, text: "Typing…", tone: "neutral" },
  saving: { icon: Loader2, text: "Saving…", tone: "neutral" },
  saved: { icon: Check, text: "Saved", tone: "success" },
  offline: { icon: CloudOff, text: "Offline, will retry", tone: "warning" },
  retrying: { icon: RefreshCw, text: "Server busy, will retry", tone: "warning" },
  failed: { icon: AlertTriangle, text: "Not saved", tone: "danger" },
  conflict: { icon: AlertTriangle, text: "Changed twice", tone: "warning" },
} as const;

const PROBLEMS: AutosaveStatus[] = ["offline", "retrying", "failed", "conflict"];

/** The quiet word about saving. A screen reader hears only a problem and the first "Saved" after it. */
export const SaveStatus: React.FC<SaveStatusProps> = ({
  status,
  savedAt,
  error,
  refused = {},
  labelOf = (field) => field,
  onRetry,
  onShowConflict,
}) => {
  const { icon: Icon, text, tone } = LOOKS[status];
  const isProblem = PROBLEMS.includes(status);
  // "over" is the time between that "Saved" and the next word typed.
  const [trouble, setTrouble] = useState<"none" | "open" | "over">("none");
  const next = isProblem
    ? "open"
    : status === "saved" && trouble === "open"
      ? "over"
      : status !== "saved" && trouble === "over"
        ? "none"
        : trouble;
  if (next !== trouble) setTrouble(next);
  const isAnnounced = isProblem || next === "over";
  const fields = Object.keys(refused);
  const names = fields.map(labelOf).join(", ");
  // The attendance has no words of its own beside it; a text box has.
  const isSaidAtField = names !== "" && !fields.some((field) => field.startsWith("attendance."));
  const words = (
    <>
      {status === "saved" && savedAt ? `Saved ${formatClock(savedAt)}` : text}
      {status === "failed" && (
        <span className="text-tone-danger-text">
          : {names ? `${names}. ` : ""}
          <span className={cn(isSaidAtField && "max-md:sr-only")}>
            {errorMessage(error, "the server refused it.")}
          </span>
        </span>
      )}
    </>
  );
  const action =
    status === "conflict" && onShowConflict
      ? { label: "Show both versions", run: onShowConflict }
      : ["offline", "retrying", "failed"].includes(status)
        ? { label: "Retry", run: onRetry }
        : null;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs">
      <Icon
        className={cn(
          "h-3.5 w-3.5 shrink-0",
          toneTextClass[tone],
          status === "saving" && "animate-spin motion-reduce:animate-none"
        )}
        aria-hidden="true"
      />
      {/* Always there: a live region that comes together with its text may stay unread. */}
      <span className="text-muted-foreground">
        <span role="status" aria-live="polite">
          {isAnnounced && words}
        </span>
        {!isAnnounced && words}
      </span>
      {action && (
        <Button
          type="button"
          variant="link"
          size="xs"
          // A 44px target on touch that does not make the sticky header taller.
          className={cn("h-auto px-1 pointer-coarse:-my-3.5", touchTarget)}
          onClick={action.run}
        >
          {action.label}
        </Button>
      )}
    </span>
  );
};
