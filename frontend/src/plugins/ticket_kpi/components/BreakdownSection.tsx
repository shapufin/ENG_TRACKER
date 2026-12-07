import React from "react";
import { GlassCard } from "@/components/ui/GlassCard";
import { FilterChipRow } from "@/components/ui/FilterChipRow";
import { RankedBars } from "./RankedBars";

export type StatusGroupFilter = "open" | "closed" | "cancelled" | "other";

export interface BreakdownData {
  has_data: boolean;
  by_category: Record<string, number>;
  by_priority: Record<string, number>;
  by_status: Record<string, number>;
  clients: { id: number; name: string }[];
}

type RecordField = "status" | "priority" | "category";

interface BreakdownSectionProps {
  data: BreakdownData | undefined;
  group: StatusGroupFilter | null;
  clientId: number | null;
  onGroupChange: (group: StatusGroupFilter | null) => void;
  onClientChange: (clientId: number | null) => void;
  onRecordFilter?: (field: RecordField, value: string) => void;
}

/** A breakdown whose only value is "Unspecified" says nothing (the export has no such column). */
const isUnspecifiedOnly = (data: Record<string, number> | undefined): boolean => {
  const keys = Object.keys(data ?? {});
  return keys.length === 1 && keys[0] === "Unspecified";
};

const GROUPS: { value: StatusGroupFilter; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "closed", label: "Closed" },
  { value: "cancelled", label: "Cancelled" },
  { value: "other", label: "Other" },
];

/**
 * Status, priority and category for the selected month. The filters sit in
 * this section on purpose: they narrow these three lists only, not the totals
 * above, and the helper line says so.
 */
export const BreakdownSection: React.FC<BreakdownSectionProps> = ({
  data,
  group,
  clientId,
  onGroupChange,
  onClientChange,
  onRecordFilter,
}) => {
  const clients = data?.clients ?? [];
  const filtered = group !== null || clientId !== null;
  return (
    <section aria-labelledby="ticket-breakdown-title">
      <GlassCard className="@container" animateOnMount={false}>
        <div className="space-y-2 p-4">
          <div>
            <h3 id="ticket-breakdown-title" className="text-lg font-semibold">
              Where the tickets went
            </h3>
            <p className="text-muted-foreground text-xs">
              {filtered
                ? "Filtered. The totals above still cover the whole month."
                : "Every ticket of the month, grouped three ways."}
            </p>
          </div>
          <FilterChipRow<StatusGroupFilter>
            label="Status"
            options={GROUPS}
            selected={group ? [group] : []}
            onToggle={(value) => onGroupChange(value === group ? null : value)}
          />
          {clients.length > 1 && (
            <FilterChipRow<string>
              label="Client"
              options={clients.map((c) => ({ value: String(c.id), label: c.name }))}
              selected={clientId !== null ? [String(clientId)] : []}
              onToggle={(value) =>
                onClientChange(Number(value) === clientId ? null : Number(value))
              }
            />
          )}
        </div>
        <div className="bg-border grid grid-cols-1 gap-px @xl:grid-cols-2 @4xl:grid-cols-3">
          <RankedBars
            title="Status"
            onValueSelect={onRecordFilter && ((value) => onRecordFilter("status", value))}
            data={data?.by_status ?? {}}
            tone={1}
            emptyText="No tickets with this filter."
          />
          {!isUnspecifiedOnly(data?.by_priority) && (
            <RankedBars
              title="Priority"
              onValueSelect={onRecordFilter && ((value) => onRecordFilter("priority", value))}
              data={data?.by_priority ?? {}}
              tone={3}
              emptyText="No tickets with this filter."
            />
          )}
          {!isUnspecifiedOnly(data?.by_category) && (
            <RankedBars
              title="Category"
              onValueSelect={onRecordFilter && ((value) => onRecordFilter("category", value))}
              data={data?.by_category ?? {}}
              tone={2}
              emptyText="No tickets with this filter."
            />
          )}
        </div>
      </GlassCard>
    </section>
  );
};
