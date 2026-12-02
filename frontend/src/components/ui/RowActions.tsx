import React from "react";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { toneSurfaceClass } from "@/components/ui/tone";
import { RowActionsPillContext } from "./RowActionsPillContext";

export interface RowAction {
  /** Full accessible name, e.g. "Edit user alice". */
  label: string;
  /** Short pill-only label, e.g. "Edit". Rendered next to the icon inside
   * the floating RowActionsPill on wide screens (hidden below `xl`, like the
   * AdminTABLE mockup); the actions column stays icon-only. */
  shortLabel?: string;
  icon: LucideIcon;
  onClick: () => void;
  tone?: "default" | "danger" | "warning" | "success";
  disabled?: boolean;
  /** Why the action is disabled; shown in a tooltip and exposed as the button description. */
  disabledReason?: string;
  /** Tooltip text; defaults to `label` when omitted. */
  tooltip?: string;
  /** Stay visible without hover on every pointer. Owner ruling 2026-11-29: user-facing
   * Approve and Reject are always visible; view, edit and delete keep the hover reveal. */
  alwaysVisible?: boolean;
}

export type RowActionsAppearance = "quiet" | "boxed";

/**
 * Idle colour + hover treatment per tone. The default action sits quiet
 * (`text-muted-foreground`, soft `bg-muted` hover, the AdminGUI mockup
 * language); destructive/warning/success keep their status colour and gain a
 * matching tinted hover well. The hover utilities override the ghost variant's
 * `hover:bg-accent/70` because `className` is merged last.
 */
const TONE_CLASS: Record<NonNullable<RowAction["tone"]>, string> = {
  default: "text-muted-foreground hover:bg-muted hover:text-foreground",
  danger: "text-destructive hover:bg-tone-danger-surface",
  warning: "text-tone-warning-text hover:bg-tone-warning-surface",
  success: "text-tone-success-text hover:bg-tone-success-surface",
};

/** Hidden until the row is hovered/focused/selected, on fine pointers only. */
const HOVER_REVEAL_CLASS =
  "pointer-fine:opacity-0 pointer-fine:group-hover/row:opacity-100 pointer-fine:group-has-[:focus-visible]/row:opacity-100 pointer-fine:group-data-[state=selected]/row:opacity-100 transition-opacity duration-150 motion-reduce:transition-none";

/** Fixed-square boxed button chrome for `appearance="boxed"` (mockup decision actions). */
const BOXED_ACTION_CLASS =
  "inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors motion-reduce:transition-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:outline-hidden disabled:cursor-not-allowed disabled:opacity-50";

const RowActionButton: React.FC<{ action: RowAction; appearance: RowActionsAppearance }> = ({
  action,
  appearance,
}) => {
  const {
    label,
    shortLabel,
    icon: Icon,
    onClick,
    tone = "default",
    disabled,
    disabledReason,
    tooltip,
  } = action;
  const reasonId = React.useId();
  const inPill = React.useContext(RowActionsPillContext);
  const explained = Boolean(disabled && disabledReason);
  const tip = tooltip ?? label;
  // Pill-only text labels: the fixed-square icon size cannot hold text, so a
  // labelled pill action uses the auto-width control-sm size instead.
  const showLabel = appearance === "quiet" && inPill && Boolean(shortLabel);

  const button =
    appearance === "boxed" ? (
      <button
        type="button"
        aria-label={label}
        aria-describedby={explained ? reasonId : undefined}
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
        className={cn(
          BOXED_ACTION_CLASS,
          tone === "default"
            ? "text-muted-foreground hover:bg-muted hover:text-foreground"
            : cn("border", toneSurfaceClass[tone], "hover:opacity-80")
        )}
      >
        <Icon
          className="h-3.5 w-3.5 shrink-0"
          strokeWidth={tone === "default" ? undefined : 2.25}
          aria-hidden="true"
        />
      </button>
    ) : (
      <Button
        type="button"
        variant="ghost"
        size={showLabel ? "control-sm" : "control-icon-sm"}
        className={cn(TONE_CLASS[tone], showLabel && "gap-1 whitespace-nowrap")}
        aria-label={label}
        aria-describedby={explained ? reasonId : undefined}
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
      >
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
        {showLabel && <span className="hidden text-xs font-medium xl:inline">{shortLabel}</span>}
      </Button>
    );
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {explained ? (
          <span className="inline-flex" tabIndex={0}>
            {button}
          </span>
        ) : (
          button
        )}
      </TooltipTrigger>
      <TooltipContent>{explained ? disabledReason : tip}</TooltipContent>
      {explained && (
        <span id={reasonId} className="sr-only">
          {disabledReason}
        </span>
      )}
    </Tooltip>
  );
};

export const RowActions: React.FC<{
  actions: RowAction[];
  reveal?: "hover" | "always";
  /** "quiet" (default): ghost icon buttons. "boxed": fixed h-7 w-7 tinted squares. */
  appearance?: RowActionsAppearance;
}> = ({ actions, reveal = "hover", appearance = "quiet" }) => {
  // With no pinned action the container carries the reveal exactly as before.
  // Once an action is alwaysVisible the container cannot hide (it would hide
  // the pinned action too), so each hover-revealed action gets the reveal on
  // its own wrapper — keeping it off the Button, whose twMerge would drop the
  // transition list and whose disabled:opacity-50 must not fight opacity-100.
  const hasPinned = reveal === "hover" && actions.some((action) => action.alwaysVisible);
  return (
    <TooltipProvider delayDuration={200}>
      <div
        className={cn(
          "flex items-center justify-end",
          appearance === "boxed" ? "gap-1" : "gap-0.5",
          reveal === "hover" && !hasPinned && HOVER_REVEAL_CLASS
        )}
      >
        {actions.map((action) =>
          hasPinned && !action.alwaysVisible ? (
            <span key={action.label} className={cn("inline-flex", HOVER_REVEAL_CLASS)}>
              <RowActionButton action={action} appearance={appearance} />
            </span>
          ) : (
            <RowActionButton key={action.label} action={action} appearance={appearance} />
          )
        )}
      </div>
    </TooltipProvider>
  );
};
