import type { CalendarEvent } from "./types";

export const calendarSurface =
  "rounded-xl border border-border/70 bg-card/95 text-card-foreground backdrop-blur-xl";

export const calendarGridHeader = "border-b border-border/60 bg-card";

type CalendarTone = {
  surface: string;
  title: string;
  meta: string;
  chip: string;
  badge: string;
};

// NOTE: every class string below must be a COMPLETE literal — Tailwind's JIT
// scanner cannot see classes constructed dynamically (plan §5 precision rule).
export const calendarEventTypeStyles: Record<CalendarEvent["type"], CalendarTone> = {
  vacation: {
    surface: "border-tone-success-border bg-tone-success-surface",
    title: "text-tone-success-text",
    meta: "text-tone-success-text",
    chip: "bg-tone-success-surface text-tone-success-text",
    badge: "border-tone-success-border bg-tone-success-surface text-tone-success-text",
  },
  sick: {
    surface: "border-tone-danger-border bg-tone-danger-surface",
    title: "text-tone-danger-text",
    meta: "text-tone-danger-text",
    chip: "bg-tone-danger-surface text-tone-danger-text",
    badge: "border-tone-danger-border bg-tone-danger-surface text-tone-danger-text",
  },
  recovery_holiday: {
    surface: "border-tone-accent-border bg-tone-accent-surface",
    title: "text-tone-accent-text",
    meta: "text-tone-accent-text",
    chip: "bg-tone-accent-surface text-tone-accent-text",
    badge: "border-tone-accent-border bg-tone-accent-surface text-tone-accent-text",
  },
  leave: {
    surface: "border-tone-neutral-border bg-tone-neutral-surface",
    title: "text-tone-neutral-text",
    meta: "text-tone-neutral-text",
    chip: "bg-tone-neutral-surface text-tone-neutral-text",
    badge: "border-tone-neutral-border bg-tone-neutral-surface text-tone-neutral-text",
  },
  standby: {
    surface: "border-tone-warning-border bg-tone-warning-surface",
    title: "text-tone-warning-text",
    meta: "text-tone-warning-text",
    chip: "bg-tone-warning-surface text-tone-warning-text",
    badge: "border-tone-warning-border bg-tone-warning-surface text-tone-warning-text",
  },
  holiday: {
    surface: "border-tone-info-border bg-tone-info-surface",
    title: "text-tone-info-text",
    meta: "text-tone-info-text",
    chip: "bg-tone-info-surface text-tone-info-text",
    badge: "border-tone-info-border bg-tone-info-surface text-tone-info-text",
  },
};

export const calendarEventStatusStyles: Record<CalendarEvent["status"], CalendarTone> = {
  pending: {
    surface: "border-orange-200 bg-orange-50 dark:border-orange-500/30 dark:bg-orange-950/40",
    title: "text-orange-700 dark:text-orange-300",
    meta: "text-orange-600 dark:text-orange-400",
    chip: "bg-orange-500/25 text-orange-900 dark:bg-orange-500/30 dark:text-orange-300",
    badge: "border-orange-500/30 bg-orange-500/15 text-orange-700 dark:text-orange-300",
  },
  approved: {
    surface: "border-tone-success-border bg-tone-success-surface",
    title: "text-tone-success-text",
    meta: "text-tone-success-text",
    chip: "bg-tone-success-surface text-tone-success-text",
    badge: "border-tone-success-border bg-tone-success-surface text-tone-success-text",
  },
  rejected: {
    surface: "border-tone-danger-border bg-tone-danger-surface",
    title: "text-tone-danger-text",
    meta: "text-tone-danger-text",
    chip: "bg-tone-danger-surface text-tone-danger-text",
    badge: "border-tone-danger-border bg-tone-danger-surface text-tone-danger-text",
  },
};
