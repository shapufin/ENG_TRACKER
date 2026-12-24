import type { User } from "@/types";

export const teamLabel = (user: User) =>
  user.teams?.[0]?.name || (user as User & { team_name?: string }).team_name || "No team";

export const userDisplayName = (user: User) =>
  user.full_name || `${user.first_name ?? ""} ${user.last_name ?? ""}`.trim() || user.username;

export const typeFilters = [
  { key: "vacation" as const, label: "Vacation", dot: "bg-tone-success-text" },
  { key: "sick" as const, label: "Sick", dot: "bg-tone-danger-text" },
  { key: "recovery_holiday" as const, label: "Recovery", dot: "bg-tone-accent-text" },
  { key: "leave" as const, label: "Leave", dot: "bg-muted-foreground" },
  { key: "standby" as const, label: "Standby", dot: "bg-tone-warning-text" },
] as const;
