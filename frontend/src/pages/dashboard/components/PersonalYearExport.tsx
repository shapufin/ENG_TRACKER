import React, { useMemo, useRef, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DashboardSectionShell } from "@/components/dashboard/DashboardSectionShell";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { currentBusinessYear } from "@/lib/date-format-utils";
import { toneTextClass } from "@/components/ui/tone";
import {
  downloadPersonalYearExport,
  personalYearExportErrorMessage,
  type PersonalYearExportFile,
} from "@/services/personalYearExportService";

export const PersonalYearExport: React.FC = () => {
  const currentYear = currentBusinessYear();
  const years = useMemo(
    () =>
      Array.from({ length: Math.max(1, currentYear - 1999) }, (_, index) => currentYear - index),
    [currentYear]
  );
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const year = selectedYear ?? currentYear;
  const [isDownloading, setIsDownloading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const announcement = useRef<HTMLParagraphElement>(null);

  const focusAnnouncement = () => requestAnimationFrame(() => announcement.current?.focus());

  const download = async (file: PersonalYearExportFile) => {
    setIsDownloading(true);
    setError(false);
    setMessage("");
    const activeYear = selectedYear ?? currentBusinessYear();
    try {
      const result = await downloadPersonalYearExport(activeYear, file);
      if (result.hasRecords) {
        setMessage(
          result.hasUnavailableSections
            ? "Your annual records download is ready. Some sections are unavailable for your account."
            : "Your annual records download is ready."
        );
      } else if (!result.hasAvailableSections) {
        setMessage("No sections are available for your account; an empty report was downloaded.");
      } else if (result.hasUnavailableSections) {
        setMessage(
          `No records were found in available sections for ${activeYear}; an empty report was downloaded. Some sections are unavailable for your account.`
        );
      } else {
        setMessage(`No records were found for ${activeYear}; an empty report was downloaded.`);
      }
    } catch (downloadError) {
      setError(true);
      setMessage(await personalYearExportErrorMessage(downloadError));
      focusAnnouncement();
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <DashboardSectionShell
      title="Download your year"
      subtitle="Download your own overtime, standby, leave, and employee-visible shared records as a PDF, XLSX, or ZIP. The current year is year to date and provisional."
      bodyClassName="grid-cols-1"
      controls={
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
          <span id="personal-year-label" className="sr-only">
            Reporting year
          </span>
          <Select
            value={String(year)}
            onValueChange={(value) => setSelectedYear(Number(value))}
            disabled={isDownloading}
          >
            <SelectTrigger
              className="min-h-11 w-full sm:w-36"
              aria-labelledby="personal-year-label"
              controlSize="sm"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {years.map((option) => (
                <SelectItem key={option} value={String(option)}>
                  {option}
                  {option === currentYear ? " (year to date)" : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {(["pdf", "xlsx", "zip"] as const).map((file) => (
            <Button
              key={file}
              type="button"
              variant={file === "zip" ? "default" : "outline"}
              onClick={() => {
                if (!isDownloading) void download(file);
              }}
              aria-disabled={isDownloading}
              aria-busy={isDownloading}
              className="min-h-11 w-full aria-disabled:cursor-not-allowed aria-disabled:opacity-60 sm:w-auto"
            >
              <Download aria-hidden="true" className="mr-2 h-4 w-4" />
              {`Download ${file.toUpperCase()}`}
            </Button>
          ))}
        </div>
      }
    >
      <p
        ref={announcement}
        tabIndex={-1}
        aria-live={error ? "assertive" : "polite"}
        role={error ? "alert" : "status"}
        className={`min-h-5 text-sm ${error ? toneTextClass.danger : "text-muted-foreground"}`}
      >
        {message || (isDownloading ? "Preparing your annual records…" : "")}
      </p>
    </DashboardSectionShell>
  );
};
