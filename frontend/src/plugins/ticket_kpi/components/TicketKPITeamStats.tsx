import React from "react";
import { KpiStrip } from "@/components/ui/KpiStrip";

interface TicketKPITeamStatsProps {
  totalRecords: number;
  uniqueUsers: number;
  uniqueMonths: number;
}

export const TicketKPITeamStats: React.FC<TicketKPITeamStatsProps> = ({
  totalRecords,
  uniqueUsers,
  uniqueMonths,
}) => (
  <KpiStrip
    ariaLabel="Imported records"
    phoneColumns={3}
    items={[
      {
        id: "records",
        label: "Total Records",
        value: String(totalRecords),
        subtext: "In selected period",
      },
      { id: "members", label: "Team Members", value: String(uniqueUsers), subtext: "With imports" },
      { id: "months", label: "Active Months", value: String(uniqueMonths), subtext: "With data" },
    ]}
  />
);
