import React from "react";
import { AttendedEmployees } from "../partnership/AttendedEmployees";
import { ExternalLink, FileClock, History } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { GlassCard } from "@/components/ui/GlassCard";
import { CardHeaderBand } from "@/components/ui/CardBands";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { UserAvatar } from "@/components/calendar/UserAvatar";
import { ExportButton } from "../ExportButton";
import { avatarSeed } from "../avatarSeed";
import type { HbprEvidence, HbprEvidenceKind, HbprLeaderRow } from "../../types/tlScorecard";
import { EvidenceKindFilter, type EvidenceKindValue } from "./EvidenceKindFilter";
import {
  EVIDENCE_KIND_GROUP_LABELS,
  EVIDENCE_KIND_LABELS,
  EVIDENCE_KIND_TONE,
  formatDate,
} from "./hbprMeta";
import { PageNav } from "./PageNav";

const ALL = "all";

/** Timeline dot per kind, so the unfiltered log still reads as three streams. */
const KIND_DOT_CLASS: Record<HbprEvidenceKind, string> = {
  cadence_meeting: "bg-tone-info-text",
  epr_mid_year: "bg-tone-accent-text",
  epr_year_end: "bg-tone-success-text",
};

interface HbprEvidenceTimelineProps {
  /** The current server page, already filtered by year and leader. */
  evidence: HbprEvidence[];
  total: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  leaders: HbprLeaderRow[];
  year: number;
  kindFilter: EvidenceKindValue;
  onKindFilterChange: (kind: EvidenceKindValue) => void;
  leaderFilter: number | null;
  onLeaderFilterChange: (leaderId: number | null) => void;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  /** The squad meeting history, above the EPR participation. */
  history: React.ReactNode;
}

/** The squad meeting history, then a read-only timeline of EPR participation. */
export const HbprEvidenceTimeline: React.FC<HbprEvidenceTimelineProps> = ({
  evidence,
  total,
  page,
  pageSize,
  onPageChange,
  leaders,
  year,
  kindFilter,
  onKindFilterChange,
  leaderFilter,
  onLeaderFilterChange,
  isLoading,
  isError,
  onRetry,
  history,
}) => {
  const byId = new Map(leaders.map((l) => [l.id, l]));
  const rows = evidence;

  return (
    <section aria-label={`Governance evidence · ${year}`} className="space-y-4">
      <GlassCard animateOnMount={false} className="overflow-hidden p-0">
        <CardHeaderBand
          title={`Squad Meeting · ${year}`}
          actions={leaderFilter !== null && <ExportButton leaderId={leaderFilter} />}
        />
        <div className="flex flex-col gap-3 p-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <EvidenceKindFilter value={kindFilter} onChange={onKindFilterChange} />
          <Select
            value={leaderFilter === null ? ALL : String(leaderFilter)}
            onValueChange={(v) => onLeaderFilterChange(v === ALL ? null : Number(v))}
          >
            <SelectTrigger controlSize="sm" aria-label="Line Manager" className="w-full sm:w-56">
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
        </div>
      </GlassCard>

      {history}

      <h2 className="text-base font-semibold tracking-tight">EPR participation</h2>

      {isError ? (
        <ErrorCard title="Could not load the EPR participation" onRetry={onRetry} />
      ) : isLoading ? (
        <div aria-busy="true" className="space-y-2">
          <span className="sr-only">Loading the EPR participation…</span>
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="bg-muted/40 h-20 animate-pulse rounded-xl border" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <GlassCard animateOnMount={false} className="p-0">
          <EmptyState
            icon={History}
            title={
              kindFilter === "all"
                ? `No EPR participation recorded in ${year}`
                : `No ${EVIDENCE_KIND_GROUP_LABELS[kindFilter]} entries in ${year}`
            }
            description="Mid-year and year-end participation shows here."
            className="py-10"
          />
        </GlassCard>
      ) : (
        <>
          <PageNav
            page={page}
            pageSize={pageSize}
            total={total}
            onPageChange={onPageChange}
            noun="entries"
          />
          <ol className="border-border/70 relative ml-2 space-y-3 border-l-2 pl-5">
            {rows.map((row) => (
              <li key={row.id} className="relative">
                <span
                  aria-hidden="true"
                  className={`${KIND_DOT_CLASS[row.kind]} border-background absolute top-6 -left-[1.72rem] h-3 w-3 rounded-full border-2`}
                />
                <GlassCard animateOnMount={false} className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={EVIDENCE_KIND_TONE[row.kind]}>
                          {EVIDENCE_KIND_LABELS[row.kind]}
                        </Badge>
                        <span className="bg-muted text-foreground rounded-md px-2 py-0.5 font-mono text-xs font-medium tabular-nums">
                          {formatDate(row.occurred_on)}
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm font-semibold">
                        {row.albanian_tl_name ?? byId.get(row.albanian_tl)?.name ?? "Line Manager"}
                        {row.reporting_year && (
                          <span className="text-muted-foreground text-xs font-normal">
                            {" "}
                            · reporting {row.reporting_year}
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="text-muted-foreground flex items-center gap-2 text-xs">
                      {row.recorded_by_name ? (
                        <UserAvatar
                          name={row.recorded_by_name}
                          size="xs"
                          colorSeed={avatarSeed(row.recorded_by_name)}
                        />
                      ) : (
                        <FileClock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>Recorded by {row.recorded_by_name ?? "—"}</span>
                    </div>
                  </div>

                  {row.shared_summary && (
                    <p className="mt-3 text-sm break-words whitespace-pre-line">
                      {row.shared_summary}
                    </p>
                  )}
                  <AttendedEmployees employees={row.attended_employees} />
                  {row.action_items && (
                    <div className="border-line-subtle bg-muted/40 mt-3 rounded-lg border p-3">
                      <p className="text-muted-foreground text-xs font-medium">Action items</p>
                      <p className="mt-1 text-sm break-words whitespace-pre-line">
                        {row.action_items}
                      </p>
                    </div>
                  )}
                  {row.reference_url && (
                    <a
                      href={row.reference_url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="text-primary mt-3 inline-flex min-h-6 items-center gap-1.5 text-xs font-medium underline-offset-4 hover:underline"
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      Reference
                    </a>
                  )}
                </GlassCard>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
};
