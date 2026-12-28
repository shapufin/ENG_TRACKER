import React from "react";
import { FileSpreadsheet, FileText } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export type ReportFileFormat = "xlsx" | "pdf";
export type ReportScope = "month" | "year";

const FILES = [
  { format: "xlsx", name: "Excel", Icon: FileSpreadsheet },
  { format: "pdf", name: "PDF report", Icon: FileText },
] as const;

/** One report as Excel or PDF, for the month or the whole year. The page makes the file. */
export const MonthYearExportMenu: React.FC<{
  trigger: React.ReactElement;
  onExport: (format: ReportFileFormat, scope: ReportScope) => void;
}> = ({ trigger, onExport }) => (
  <DropdownMenu>
    <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-56">
      {FILES.map(({ format, name, Icon }, index) => (
        <React.Fragment key={format}>
          {index > 0 && <DropdownMenuSeparator />}
          <DropdownMenuItem onSelect={() => onExport(format, "month")}>
            <Icon className="h-4 w-4" aria-hidden="true" />
            {name} — this month
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onExport(format, "year")}>
            <Icon className="h-4 w-4" aria-hidden="true" />
            {name} — full year
          </DropdownMenuItem>
        </React.Fragment>
      ))}
    </DropdownMenuContent>
  </DropdownMenu>
);
