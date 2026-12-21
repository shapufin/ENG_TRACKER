import React from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { useMotionTransition } from "@/lib/motion";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useSidebarCollapsed } from "./SidebarContext";
import { LAYOUT_ID } from "@/lib/motion";

interface SidebarNavLinkProps {
  to: string;
  label: string;
  icon: React.ElementType;
  isActive: boolean;
  onItemClick?: () => void;
  /** Collapsed state. Falls back to `useSidebarCollapsed()` context so
   * plugin-injected items (rendered via PluginSlot) can opt in without a
   * prop. Standard items pass the prop explicitly from `SidebarNav`. */
  collapsed?: boolean;
  /** Pending-count badge (e.g. open approvals). Rendered as a crisp mono pill;
   * shows a corner dot indicator when the sidebar is collapsed. */
  badge?: number;
  badgeLabel?: string;
  badgeTone?: "primary" | "neutral" | "warning";
}

/**
 * Shared sidebar nav link used by both `SidebarNav` (standard items) and
 * plugin-injected sidebar items.
 *
 * Collapsed-mode invariants:
 * - The 3px active indicator bar is hidden when collapsed. The active item
 *   already shows `bg-primary/10` + `text-foreground`, so the bar (which sits
 *   at the link's far-left edge) is redundant and looks detached from the
 *   centered icon.
 * - The hover label is rendered via a Radix Tooltip portal (`side="right"`)
 *   instead of an absolutely-positioned `left-full` div. The nav container
 *   uses `overflow-y-auto` (which forces `overflow-x` to `auto` per CSS
 *   spec), so a non-portal tooltip would be clipped at the sidebar edge.
 *   The portal escapes the overflow container and positions next to the icon.
 */
export const SidebarNavLink: React.FC<SidebarNavLinkProps> = ({
  to,
  label,
  icon: Icon,
  isActive,
  onItemClick,
  collapsed: collapsedProp,
  badge,
  badgeLabel = "pending approvals",
  badgeTone = "warning",
}) => {
  const contextCollapsed = useSidebarCollapsed();
  const collapsed = collapsedProp ?? contextCollapsed;
  const collapsedLabel =
    badge !== undefined && badge > 0 ? `${label}, ${badge} ${badgeLabel}` : label;
  const activePillTransition = useMotionTransition({ type: "spring", stiffness: 460, damping: 34 });

  const badgeToneClass =
    badgeTone === "warning"
      ? "border-tone-warning-border bg-tone-warning-surface text-tone-warning-text border"
      : badgeTone === "neutral"
        ? "bg-muted text-muted-foreground"
        : isActive
          ? "bg-primary text-primary-foreground"
          : "bg-primary/10 text-primary ring-primary/20 ring-1 ring-inset";

  const className = `group relative flex items-center h-8 gap-2.5 rounded-lg px-2.5 pointer-coarse:h-10 text-sm transition-colors ${
    isActive
      ? "text-foreground font-semibold"
      : "text-muted-foreground hover:bg-accent hover:text-foreground font-medium"
  } ${collapsed ? "md:justify-center" : ""}`;

  const inner = (
    <>
      {isActive && (
        <motion.div
          layoutId={LAYOUT_ID.sidebarActive}
          className="bg-primary/10 ring-primary/25 pointer-events-none absolute inset-0 rounded-lg ring-1 ring-inset"
          transition={activePillTransition}
        />
      )}
      <Icon
        className={`relative z-10 h-4 w-4 shrink-0 ${isActive ? "text-primary" : "text-muted-foreground group-hover:text-foreground"}`}
      />
      {!collapsed && <span className="relative z-10 truncate md:inline">{label}</span>}
      {!collapsed && badge !== undefined && badge > 0 && (
        <span
          role="status"
          aria-label={`${badge} ${badgeLabel}`}
          className={`relative z-10 ml-auto rounded-md px-1.5 py-0.5 font-mono text-xs leading-none font-semibold tabular-nums ${badgeToneClass}`}
        >
          {badge}
        </span>
      )}
      {collapsed && badge !== undefined && badge > 0 && (
        <span
          aria-hidden="true"
          className={`absolute top-1.5 right-1.5 z-10 h-2 w-2 rounded-full ${badgeTone === "neutral" ? "bg-muted-foreground" : "bg-primary"}`}
        />
      )}
    </>
  );

  if (!collapsed) {
    return (
      <li>
        <Link
          to={to}
          onClick={onItemClick}
          role="menuitem"
          aria-current={isActive ? "page" : undefined}
          className={className}
        >
          {inner}
        </Link>
      </li>
    );
  }

  return (
    <li>
      <TooltipProvider delayDuration={0}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Link
              to={to}
              onClick={onItemClick}
              role="menuitem"
              aria-label={collapsedLabel}
              aria-current={isActive ? "page" : undefined}
              className={className}
            >
              {inner}
            </Link>
          </TooltipTrigger>
          <TooltipContent
            side="right"
            className="border-border bg-popover text-popover-foreground rounded-md px-2 py-1 text-xs font-medium shadow-md"
          >
            {collapsedLabel}
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    </li>
  );
};
