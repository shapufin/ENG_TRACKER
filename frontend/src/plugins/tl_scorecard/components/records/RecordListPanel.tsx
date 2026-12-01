import React, { useMemo } from "react";
import { Link } from "react-router-dom";
import {
  BadgeCheck,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Eye,
  NotebookPen,
  Pencil,
  ScrollText,
  SearchX,
  Share2,
  ThumbsDown,
  Trash2,
  TrendingUp,
  X,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { GlassCard } from "@/components/ui/GlassCard";
import { RowActions, type RowAction } from "@/components/ui/RowActions";
import type { AppColumnDef } from "@/components/ui/tableTypes";
import { UserAvatar } from "@/components/calendar/UserAvatar";
import { isForbidden } from "../hbpr/isForbidden";
import { NoAccess } from "../hbpr/NoAccess";
import { avatarSeed } from "../avatarSeed";
import { StateBadge } from "./StateBadge";
import {
  ACTION_LABELS,
  type KindConfig,
  type RecordActionId,
  type RecordRow,
  type Viewer,
} from "./recordKinds";

interface RecordSnippet {
  person: string;
  focus: string;
}

interface RecordListPanelProps {
  config: KindConfig<RecordRow>;
  /** Current page slice. */
  rows: RecordRow[];
  /** Filtered rows across all pages (for counts, pagination and the snippet). */
  total: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  latest: { row: RecordRow; snippet: RecordSnippet } | null;
  /** Clears the month filter to show the full history of this kind. */
  historyHref: string;
  /** Rows before every filter, to tell "no records" from "no match". */
  totalCount: number;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  viewer: Viewer;
  onAction: (action: RecordActionId, record: RecordRow) => void;
  /** Opens the full record detail dialog (row click, Enter key or the eye action). */
  onView: (record: RecordRow) => void;
}

const ACTION_ICONS: Record<RecordActionId, LucideIcon> = {
  edit: Pencil,
  delete: Trash2,
  share: Share2,
  resolve: CheckCircle2,
  address: ClipboardCheck,
  approve: BadgeCheck,
  reject: X,
  complete: CheckCircle2,
  cancel: XCircle,
  promote: TrendingUp,
  decline: ThumbsDown,
  "log-update": NotebookPen,
};

const ACTION_TONES: Partial<Record<RecordActionId, RowAction["tone"]>> = {
  delete: "danger",
  reject: "danger",
  cancel: "danger",
  decline: "warning",
  resolve: "success",
  address: "success",
  approve: "success",
  complete: "success",
  promote: "success",
};

/** Owner ruling 2026-11-29: Approve/Reject stay visible without hover. */
const ALWAYS_VISIBLE = new Set<RecordActionId>(["approve", "reject"]);

const Skeleton: React.FC<{ label: string }> = ({ label }) => (
  <div aria-busy="true" className="space-y-2">
    <span className="sr-only">Loading {label}...</span>
    {Array.from({ length: 3 }).map((_, i) => (
      <div key={i} className="bg-muted/40 h-12 animate-pulse rounded-lg border" />
    ))}
  </div>
);

export const RecordListPanel: React.FC<RecordListPanelProps> = ({
  config,
  rows,
  total,
  page,
  pageSize,
  onPageChange,
  latest,
  historyHref,
  totalCount,
  isLoading,
  error,
  onRetry,
  viewer,
  onAction,
  onView,
}) => {
  const columns = useMemo<AppColumnDef<RecordRow>[]>(
    () => [
      {
        id: "date",
        header: "Date",
        size: 105,
        meta: { priority: 1 },
        cell: ({ row }) => (
          <span className="font-mono text-xs whitespace-nowrap">
            {config.date(row.original)}
          </span>
        ),
      },
      {
        id: "type",
        header: "Type",
        size: 130,
        meta: { priority: 2 },
        cell: ({ row }) => (
          <Badge variant="neutral" className="whitespace-nowrap">
            {config.typeChip(row.original)}
          </Badge>
        ),
      },
      {
        id: "person",
        header: "With",
        size: 200,
        meta: { priority: 1, flex: true },
        cell: ({ row }) => {
          const person = config.person(row.original);
          return (
            <div className="flex min-w-0 items-center gap-2.5">
              <UserAvatar name={person} size="sm" colorSeed={avatarSeed(person)} />
              <span className="max-w-[10rem] truncate font-medium" title={person}>
                {person}
              </span>
            </div>
          );
        },
      },
      {
        id: "state",
        header: "State",
        size: 160,
        meta: { priority: 1 },
        cell: ({ row }) => <StateBadge {...config.state(row.original)} />,
      },
      {
        id: "actions",
        header: "Actions",
        meta: { actionsDisplay: "column" },
        cell: ({ row }) => {
          const record = row.original;
          const title = config.title(record);
          const actions: RowAction[] = [
            {
              label: `View details of ${title}`,
              icon: Eye,
              onClick: () => onView(record),
            },
            ...config.actions(record, viewer).map((action) => ({
              label: `${ACTION_LABELS[action]} ${title}`,
              icon: ACTION_ICONS[action],
              tone: ACTION_TONES[action],
              alwaysVisible: ALWAYS_VISIBLE.has(action) || undefined,
              onClick: () => onAction(action, record),
            })),
          ];
          return <RowActions actions={actions} />;
        },
      },
    ],
    [config, viewer, onView, onAction]
  );

  if (isLoading) return <Skeleton label={config.label.toLowerCase()} />;
  if (error) {
    return isForbidden(error) ? (
      <NoAccess />
    ) : (
      <ErrorCard title={`Could not load ${config.label.toLowerCase()}`} onRetry={onRetry} />
    );
  }
  if (total === 0) {
    return totalCount === 0 ? (
      <EmptyState
        icon={ClipboardList}
        title="No records yet"
        description={`${config.label} you register will show up here.`}
        className="py-10"
      />
    ) : (
      <EmptyState
        icon={SearchX}
        title="No match"
        description="Try another month or search."
        className="py-10"
      />
    );
  }

  return (
    <GlassCard animateOnMount={false} className="overflow-hidden p-0">
      <div className="border-line-subtle flex items-center justify-between gap-3 border-b px-5 py-3.5">
        <h2 className="text-foreground flex items-center gap-2 text-sm font-bold tracking-wider uppercase">
          {config.label} Records
          <span className="bg-tone-success-text h-1.5 w-1.5 rounded-full" aria-hidden="true" />
        </h2>
        <span className="text-muted-foreground text-xs">
          Showing {rows.length} of {total} records
        </span>
      </div>
      <DataTable
        embedded
        columns={columns}
        data={rows}
        pageSize={pageSize}
        getRowId={(row) => row.id.toString()}
        onRowClick={onView}
        enableColumnVisibility
        storageKey="tl-scorecard-records-cols"
        mobileCard={{ title: "person", status: "state", meta: ["date", "type"] }}
        server={{
          search: "",
          onSearchChange: () => undefined,
          page,
          total,
          onPageChange,
        }}
      />
      {latest && (
        <div className="border-line-subtle bg-muted/40 flex flex-col gap-3 border-t px-5 py-4 text-xs md:flex-row md:items-center md:justify-between">
          <div className="flex min-w-0 items-start gap-2.5">
            <span className="border-border bg-card text-muted-foreground rounded-md border p-1">
              <ScrollText className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-foreground font-bold">
                Latest {config.noun} ({latest.snippet.person}):
              </p>
              <p
                className="text-muted-foreground mt-0.5 line-clamp-2 italic"
                title={latest.snippet.focus}
              >
                &ldquo;{latest.snippet.focus}&rdquo;
              </p>
            </div>
          </div>
          <Link
            to={historyHref}
            className="text-primary inline-flex min-h-6 shrink-0 items-center font-semibold"
          >
            View full {config.noun} history →
          </Link>
        </div>
      )}
    </GlassCard>
  );
};
