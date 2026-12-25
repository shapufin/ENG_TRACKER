import React from "react";
import { AlertTriangle, Check, CloudOff, Loader2, PencilLine, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toneTextClass } from "@/components/ui/tone";
import { cn } from "@/lib/utils";
import type { AutosaveStatus } from "../../hooks/useMeetingAutosave";
import { errorMessage } from "../records/errorMessage";
import { formatClock } from "./meetingMeta";

interface SaveStatusProps {
  status: AutosaveStatus;
  savedAt: Date | null;
  error: unknown;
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

/** The quiet word about saving. Only what needs the writer is announced. */
export const SaveStatus: React.FC<SaveStatusProps> = ({
  status,
  savedAt,
  error,
  onRetry,
  onShowConflict,
}) => {
  const { icon: Icon, text, tone } = LOOKS[status];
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
      <span
        role="status"
        aria-live={action || status === "conflict" ? "polite" : "off"}
        className="text-muted-foreground"
      >
        {status === "saved" && savedAt ? `Saved ${formatClock(savedAt)}` : text}
        {status === "failed" && (
          <span className="text-tone-danger-text">
            : {errorMessage(error, "the server refused it.")}
          </span>
        )}
      </span>
      {action && (
        <Button
          type="button"
          variant="link"
          size="xs"
          // A 44px target on touch that does not make the sticky header taller.
          className="h-auto px-1 pointer-coarse:-my-3.5 pointer-coarse:min-h-11"
          onClick={action.run}
        >
          {action.label}
        </Button>
      )}
    </span>
  );
};
