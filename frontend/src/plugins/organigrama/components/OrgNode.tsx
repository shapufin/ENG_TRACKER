/** Custom React Flow node for the org chart. */
import React from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { ChevronRight, ChevronDown, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { RoleBadge } from "../types";
import { getInitials, NODE_WIDTH } from "./viewerHelpers";

export interface OrgNodeData extends Record<string, unknown> {
  nodeType: "person" | "tech";
  label: string;
  subtitle?: string;
  roleBadge?: RoleBadge;
  /** Held Tech grades, e.g. ["Infrastructure L3"] — badges under the name. */
  techLevels?: string[];
  hasChildren?: boolean;
  collapsed?: boolean;
  loading?: boolean;
  highlighted?: boolean;
}

const ROLE_BADGE_STYLES: Record<RoleBadge, string> = {
  italian_tl: "bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300",
  albanian_tl: "bg-purple-100 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300",
  project_manager: "bg-tone-success-surface text-tone-success-text",
  hr: "bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300",
  admin: "bg-red-100 text-red-700 dark:bg-rose-500/15 dark:text-rose-300",
  employee: "bg-muted text-muted-foreground",
};

const ROLE_BADGE_LABELS: Record<RoleBadge, string> = {
  italian_tl: "Manager",
  albanian_tl: "Line Manager",
  project_manager: "Project Manager",
  hr: "HR",
  admin: "Admin",
  employee: "Employee",
};

// React Flow re-invokes every node component whenever the parent's `nodes`
// array is recreated (e.g. on search/toolbar state changes in
// OrgChartPage), not just when a given node's own data changes — memoizing
// is React Flow's own documented pattern for custom node types, and this
// component is a pure function of `data` with no internal state.
export const OrgNode: React.FC<NodeProps> = React.memo(function OrgNode({ data }) {
  const nodeData = data as unknown as OrgNodeData;
  const isTech = nodeData.nodeType === "tech";
  const hasChildren = nodeData.hasChildren;
  const collapsed = nodeData.collapsed;
  const loading = nodeData.loading;
  const highlighted = nodeData.highlighted;

  return (
    <div
      className={cn(
        "cursor-pointer rounded-lg border px-4 py-2 transition-shadow",
        isTech
          ? "border-muted-foreground/40 bg-muted/50 border-dashed shadow-sm hover:shadow-md"
          : "border-border bg-card shadow-primary/10 hover:shadow-primary/20 shadow-md hover:shadow-lg",
        highlighted && "ring-2 ring-yellow-400 ring-offset-1"
      )}
      style={{ width: NODE_WIDTH }}
      role="treeitem"
      aria-expanded={hasChildren ? !collapsed : undefined}
      aria-label={`${nodeData.label}${nodeData.roleBadge ? `, ${ROLE_BADGE_LABELS[nodeData.roleBadge]}` : ""}${nodeData.techLevels?.length ? `, ${nodeData.techLevels.join(", ")}` : ""}${nodeData.subtitle ? `, ${nodeData.subtitle}` : ""}`}
      tabIndex={0}
    >
      <Handle type="target" position={Position.Top} className="opacity-0" />

      <div className="flex flex-col items-center gap-1">
        <div className="flex items-center gap-1">
          {hasChildren && (
            <span className="text-muted-foreground" aria-hidden="true">
              {loading ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : collapsed ? (
                <ChevronRight className="h-3 w-3" />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )}
            </span>
          )}
          {!isTech && (
            <div className="bg-primary/10 text-primary flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold">
              {getInitials(nodeData.label)}
            </div>
          )}
          <span className="min-w-0 text-sm font-medium break-words">{nodeData.label}</span>
        </div>
        {nodeData.subtitle && (
          <span className="text-muted-foreground text-center text-xs break-words">
            {nodeData.subtitle}
          </span>
        )}
        {nodeData.techLevels && nodeData.techLevels.length > 0 && (
          <div className="flex max-w-[180px] flex-wrap justify-center gap-1">
            {nodeData.techLevels.map((level) => (
              <span
                key={level}
                className="bg-secondary text-secondary-foreground rounded-full px-2 py-0.5 text-xs font-medium"
                title={`Tech grade: ${level}`}
              >
                {level}
              </span>
            ))}
          </div>
        )}
        {nodeData.roleBadge && (
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-xs font-medium",
              ROLE_BADGE_STYLES[nodeData.roleBadge]
            )}
            aria-label={`Role: ${ROLE_BADGE_LABELS[nodeData.roleBadge]}`}
          >
            {ROLE_BADGE_LABELS[nodeData.roleBadge]}
          </span>
        )}
      </div>

      <Handle type="source" position={Position.Bottom} className="opacity-0" />
    </div>
  );
});
