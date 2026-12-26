import React, { useMemo } from "react";
import { Link } from "react-router-dom";
import { FilterX, ScrollText } from "lucide-react";
import { SearchField } from "@/components/ui/SearchField";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/DataTable";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { FilterToolbar } from "@/components/ui/FilterToolbar";
import { GlassCard } from "@/components/ui/GlassCard";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { AppColumnDef } from "@/components/ui/tableTypes";
import { UserAvatar } from "@/components/calendar/UserAvatar";
import {
  HBPR_RECORD_RESOURCES,
  HBPR_RECORD_STATUSES,
  HBPR_RECORD_KINDS,
  type HbprRecordResource,
  type HbprRecordRow,
} from "../../hooks/useHbprWorkspaceQueries";
import type { HbprLeaderRow } from "../../types/tlScorecard";
import { avatarSeed } from "../avatarSeed";
import { formatDate, HBPR_RESOURCE_ICONS, HBPR_RESOURCE_NOUNS } from "./hbprMeta";
import { toneTextClass } from "@/components/ui/tone";
import { CardHeaderBand } from "@/components/ui/CardBands";
import { hbprRecordState } from "./hbprRecordState";
import { HbprRecordsCsvButton } from "./HbprRecordsCsvButton";
import { StateBadge } from "../records/StateBadge";

const ALL = "all";

const resourceLabel = (resource: HbprRecordResource) =>
  HBPR_RECORD_RESOURCES.find((r) => r.value === resource)?.label ?? resource;

export interface HbprRecordFilters {
  /** One kind is always selected: the API pages a single record type at a time. */
  resource: HbprRecordResource;
  leader: number | null;
  status: string;
  /** YYYY-MM, or "" for every period. */
  period: string;
  /** Server-side text search across every page (same `?q=` as the endpoints). */
  q: string;
}

interface HbprRecordExplorerProps {
  /** The current server page of rows. */
  rows: HbprRecordRow[];
  total: number;
  /** Per-kind server counts for the sidebar (leader + period scope). */
  counts: Record<string, number> | null;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  leaders: HbprLeaderRow[];
  filters: HbprRecordFilters;
  onFilterChange: <K extends keyof HbprRecordFilters>(key: K, value: HbprRecordFilters[K]) => void;
  onReset: () => void;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
}

/** Read-only explorer over the HBPR's governance records (never employee 1:1s). */
export const HbprRecordExplorer: React.FC<HbprRecordExplorerProps> = ({
  rows,
  total,
  counts,
  page,
  pageSize,
  onPageChange,
  leaders,
  filters,
  onFilterChange,
  onReset,
  isLoading,
  isError,
  onRetry,
}) => {
  // Typing is local; the URL (and so both server queries) updates once typing pauses.
  const [draftQ, setDraftQ] = React.useState<string | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  React.useEffect(() => () => clearTimeout(timer.current), []);
  const onSearchChange = (value: string) => {
    setDraftQ(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      onFilterChange("q", value);
      setDraftQ(null);
    }, 300);
  };
  const resetFilters = () => {
    clearTimeout(timer.current);
    setDraftQ(null);
    onReset();
  };
  const [openKey, setOpenKey] = React.useState<string | null>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const open = isLoading || isError ? undefined : rows.find((row) => row.key === openKey);
  const isMeetings = filters.resource === "meetings";
  const statuses = HBPR_RECORD_STATUSES[filters.resource];
  const hasFilters =
    filters.leader !== null || filters.status !== "" || filters.period !== "" || filters.q !== "";
  const noun = HBPR_RESOURCE_NOUNS[filters.resource];
  const cardTitle = `${resourceLabel(filters.resource)} Records`;

  let latest: HbprRecordRow | null = null;
  for (const row of rows) {
    if (row.detail === "—") continue;
    if (!latest || row.date > latest.date) latest = row;
  }
  // The history link keeps kind + leader and drops period + status: the full
  // history of this kind, not a second empty filtered view.
  const historyHref =
    `?view=records&kind=${HBPR_RECORD_KINDS[filters.resource]}` +
    (filters.leader !== null ? `&leader=${filters.leader}` : "");

  // The pager is the shared table footer (server-paged), so the card header
  // carries the range: "Showing 26–50 of 60 records".
  const rangeFrom = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeTo = Math.min(page * pageSize, total);
  const rangeLabel =
    total === 0 ? "Showing 0 of 0 records" : `Showing ${rangeFrom}–${rangeTo} of ${total} records`;

  const columns = useMemo<AppColumnDef<HbprRecordRow>[]>(
    () => [
      {
        id: "date",
        accessorKey: "date",
        header: "Date",
        size: 110,
        cell: ({ row }) => (
          <span className="font-mono text-xs whitespace-nowrap tabular-nums">
            {formatDate(row.original.date)}
          </span>
        ),
      },
      {
        id: "type",
        accessorKey: "resource",
        header: "Type",
        size: 140,
        cell: ({ row }) => (
          <Badge variant="neutral" className="whitespace-nowrap">
            {resourceLabel(row.original.resource)}
          </Badge>
        ),
      },
      {
        id: "subject",
        accessorKey: "subject",
        header: "With",
        size: 190,
        cell: ({ row }) => (
          <div className="flex min-w-0 items-center gap-2.5">
            <UserAvatar
              name={row.original.subject}
              size="sm"
              colorSeed={avatarSeed(row.original.subject)}
            />
            <span className="max-w-[10rem] truncate font-medium" title={row.original.subject}>
              {row.original.subject}
            </span>
          </div>
        ),
      },
      {
        id: "detail",
        accessorKey: "detail",
        header: "Focus / Notes preview",
        size: 320,
        meta: { truncate: true },
        cell: ({ row }) => <span className="text-muted-foreground">{row.original.detail}</span>,
      },
      {
        id: "state",
        header: "State",
        size: 180,
        enableSorting: false,
        cell: ({ row }) => (
          <StateBadge
            {...hbprRecordState(row.original.resource, row.original.status, row.original.date)}
          />
        ),
      },
      {
        id: "owner",
        accessorKey: "owner_name",
        header: "Owner",
        size: 130,
        meta: { truncate: true },
        cell: ({ row }) => (
          <span className="text-muted-foreground text-xs">{row.original.owner_name}</span>
        ),
      },
      ...(isMeetings
        ? [
            {
              id: "actions",
              header: "Actions",
              enableHiding: false,
              enableSorting: false,
              cell: ({ row }: { row: { original: HbprRecordRow } }) => {
                const meeting = row.original;
                if (!meeting.publishedSummary) return null;
                return (
                  <Button
                    variant="outline"
                    size="sm"
                    className="min-h-11 sm:min-h-9"
                    aria-label={`View ${meeting.subject} summary on ${formatDate(meeting.date)}`}
                    onClick={(event) => {
                      triggerRef.current = event.currentTarget;
                      setOpenKey(meeting.key);
                    }}
                  >
                    View
                  </Button>
                );
              },
            },
          ]
        : []),
    ],
    [isMeetings]
  );

  return (
    <section aria-label="Governance records" className="space-y-4">
      <GlassCard animateOnMount={false} className="p-4">
        <FilterToolbar>
          <FilterToolbar.Search>
            <SearchField
              controlSize="sm"
              slashFocus
              aria-label="Search records"
              placeholder="Search all records…"
              value={draftQ ?? filters.q}
              onChange={onSearchChange}
            />
          </FilterToolbar.Search>

          <Select
            value={filters.leader === null ? ALL : String(filters.leader)}
            onValueChange={(v) => onFilterChange("leader", v === ALL ? null : Number(v))}
          >
            <SelectTrigger controlSize="sm" aria-label="Line Manager" className="w-full sm:w-auto">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All Line Managers</SelectItem>
              {leaders.map((leader) => (
                <SelectItem key={leader.id} value={String(leader.id)}>
                  {leader.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {statuses.length > 0 && (
            <Select
              value={filters.status === "" ? ALL : filters.status}
              onValueChange={(v) => onFilterChange("status", v === ALL ? "" : v)}
            >
              <SelectTrigger controlSize="sm" aria-label="Status" className="w-full sm:w-auto">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All statuses</SelectItem>
                {statuses.map((status) => (
                  <SelectItem key={status} value={status}>
                    {status.replace(/_/g, " ")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <Input
            type="month"
            controlSize="sm"
            aria-label="Period"
            className="w-full sm:w-auto"
            value={filters.period}
            onChange={(e) => onFilterChange("period", e.target.value)}
          />

          <FilterToolbar.Group>
            <HbprRecordsCsvButton
              kind={HBPR_RECORD_KINDS[filters.resource]}
              leader={filters.leader}
              status={filters.status}
              period={filters.period}
              q={filters.q}
              disabled={draftQ !== null || isLoading || isError}
            />
            {hasFilters && (
              <Button variant="ghost" size="control-sm" onClick={resetFilters}>
                <FilterX className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                Clear filters
              </Button>
            )}
          </FilterToolbar.Group>
        </FilterToolbar>
      </GlassCard>

      <div className="grid items-start gap-4 lg:grid-cols-[14rem_1fr]">
        <nav aria-label="Record types" className="min-w-0">
          <div className="lg:hidden">
            <Label htmlFor="hbpr-kind">Record type</Label>
            <Select
              value={filters.resource}
              onValueChange={(v) => onFilterChange("resource", v as HbprRecordResource)}
            >
              <SelectTrigger id="hbpr-kind" controlSize="sm" className="mt-1.5">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {HBPR_RECORD_RESOURCES.map((r) => (
                  <SelectItem key={r.value} value={r.value}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {/* Per-kind totals would cost one request per kind; the API pages a
              single kind at a time, so only the active kind shows its server total. */}
          <GlassCard animateOnMount={false} className="hidden p-3 lg:block">
            <p className="text-muted-foreground px-3 py-2 text-xs font-bold">Record types</p>
            <ul className="space-y-1.5">
              {HBPR_RECORD_RESOURCES.map((r) => {
                const active = r.value === filters.resource;
                // The summary is keyed by the shared kind vocabulary and takes
                // no ?status= (per-kind vocabularies); until it loads, the
                // active kind falls back to its own page total.
                const count = counts?.[HBPR_RECORD_KINDS[r.value]] ?? (active ? total : null);
                const Icon = HBPR_RESOURCE_ICONS[r.value].icon;
                const tone = HBPR_RESOURCE_ICONS[r.value].tone;
                return (
                  <li key={r.value}>
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => onFilterChange("resource", r.value)}
                      className={`group flex min-h-11 w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm transition-colors ${
                        active
                          ? "bg-foreground text-background font-semibold shadow-sm"
                          : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                      }`}
                    >
                      <Icon
                        className={`h-4 w-4 shrink-0 ${toneTextClass[tone]}`}
                        aria-hidden="true"
                      />
                      <span className="truncate">{r.label}</span>{" "}
                      {count !== null && (
                        <span
                          className={`ml-auto rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${
                            active
                              ? "bg-background/20 text-background"
                              : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {count}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </GlassCard>
        </nav>

        <div className="min-w-0">
          {isError ? (
            <ErrorCard title="Could not load governance records" onRetry={onRetry} />
          ) : isLoading ? (
            <div aria-busy="true" className="space-y-2">
              <span className="sr-only">Loading governance records…</span>
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="bg-muted/40 h-14 animate-pulse rounded-xl border" />
              ))}
            </div>
          ) : (
            <GlassCard animateOnMount={false} className="overflow-hidden p-0">
              <CardHeaderBand
                title={
                  <>
                    {cardTitle}
                    <span
                      className="bg-tone-success-text h-1.5 w-1.5 rounded-full"
                      aria-hidden="true"
                    />
                  </>
                }
                actions={<span className="text-muted-foreground text-xs">{rangeLabel}</span>}
              />
              <DataTable
                embedded
                columns={columns}
                data={rows}
                getRowId={(row) => row.key}
                pageSize={pageSize}
                server={{
                  search: filters.q,
                  onSearchChange: (value) => onFilterChange("q", value),
                  page,
                  total,
                  onPageChange,
                }}
                enableColumnVisibility
                storageKey="hbpr-records-cols"
                emptyMessage={
                  hasFilters ? "No records match these filters" : "No governance records yet"
                }
                emptyStateAction={
                  hasFilters ? (
                    <Button variant="outline" size="sm" onClick={resetFilters}>
                      <FilterX className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                      Clear filters
                    </Button>
                  ) : undefined
                }
                mobileCard={{
                  title: "subject",
                  status: "state",
                  meta: ["date", "type", "detail", "owner"],
                }}
              />
              {latest && rows.length > 0 && (
                <div className="border-line-subtle bg-muted/40 flex flex-col gap-3 border-t px-5 py-4 text-xs md:flex-row md:items-center md:justify-between">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span className="border-border bg-card text-muted-foreground rounded-md border p-1">
                      <ScrollText className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-foreground font-bold">
                        Latest {noun} ({latest.subject}):
                      </p>
                      <p
                        className="text-muted-foreground mt-0.5 line-clamp-2 italic"
                        title={latest.detail}
                      >
                        &ldquo;{latest.detail}&rdquo;
                      </p>
                    </div>
                  </div>
                  <Link
                    to={historyHref}
                    className="text-primary inline-flex min-h-6 shrink-0 items-center font-semibold"
                  >
                    View full {noun} history →
                  </Link>
                </div>
              )}
            </GlassCard>
          )}
        </div>
      </div>
      {open?.publishedSummary && (
        <Dialog open onOpenChange={(next) => !next && setOpenKey(null)}>
          <DialogContent
            size="lg"
            onCloseAutoFocus={(event) => {
              if (!triggerRef.current?.isConnected) return;
              event.preventDefault();
              triggerRef.current.focus();
              triggerRef.current = null;
            }}
          >
            <DialogHeader>
              <DialogTitle>{open.subject}</DialogTitle>
              <DialogDescription>
                {hbprRecordState(open.resource, open.status).label} · {formatDate(open.date)} ·{" "}
                {open.owner_name}
              </DialogDescription>
            </DialogHeader>
            <DialogBody>
              <p className="text-sm break-words whitespace-pre-wrap">{open.publishedSummary}</p>
            </DialogBody>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
};
