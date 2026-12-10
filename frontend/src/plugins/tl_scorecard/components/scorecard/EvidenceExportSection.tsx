import React from "react";
import { FileSpreadsheet } from "lucide-react";
import { GlassCard } from "@/components/ui/GlassCard";
import { ExportButton } from "../ExportButton";

interface EvidenceExportSectionProps {
  leaderId?: number;
  year: number;
}

/**
 * Focused export surface: the workbook is the evidence package the Line Manager hands
 * to their Manager, so it gets its own section rather than a stray button.
 */
export const EvidenceExportSection: React.FC<EvidenceExportSectionProps> = ({ leaderId, year }) => (
  <section aria-labelledby="tl-evidence-export" className="space-y-3">
    <h2 id="tl-evidence-export" className="text-base font-semibold">
      Report export
    </h2>
    <GlassCard animateOnMount={false} className="p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 font-medium">
            <FileSpreadsheet className="text-primary/50 h-4 w-4" aria-hidden="true" />
            Governance report workbook
          </p>
          <p className="text-muted-foreground mt-1 text-xs">
            Scorecard metrics, governance records and the HBPR↔Line Manager partnership log for{" "}
            {year}. Employee one-on-one content is never included.
          </p>
        </div>
        <ExportButton
          leaderId={leaderId}
          month={`${year}-01-01`}
          label={`Download ${year} workbook`}
          workbookOnly
        />
      </div>
    </GlassCard>
  </section>
);
