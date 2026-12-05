import React, { useRef, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toneTextClass } from "@/components/ui/tone";
import { currentBusinessYear } from "@/lib/date-format-utils";
import {
  downloadYearPack,
  yearPackErrorMessage,
  type YearPackFile,
  type YearPackResult,
} from "../services/yearPackService";

/** The oldest year the endpoint accepts. */
const FIRST_YEAR = 2000;
const FILES: readonly YearPackFile[] = ["pdf", "xlsx", "zip"];

interface YearPackDialogProps {
  /** Set when a leader exports the member whose page is open. */
  memberId?: number;
  /** Signed-in account, used to describe a self-view opened through the team page. */
  viewerId?: number;
  memberName?: string;
}

const outcomeMessage = (result: YearPackResult, year: number): string => {
  if (result.hasRecords) {
    return result.hasUnavailableSections
      ? "The year pack download is ready. Some sections are not available."
      : "The year pack download is ready.";
  }
  if (!result.hasAvailableSections)
    return "No sections are available; an empty report was downloaded.";
  const empty = `No records were found for ${year}; an empty report was downloaded.`;
  return result.hasUnavailableSections ? `${empty} Some sections are not available.` : empty;
};

const YearPackForm: React.FC<YearPackDialogProps> = ({ memberId }) => {
  const currentYear = currentBusinessYear();
  const initialYear = useRef(currentYear).current;
  const [year, setYear] = useState(currentYear);
  const [isDownloading, setIsDownloading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const announcement = useRef<HTMLParagraphElement>(null);
  const years = Array.from(
    { length: currentYear - FIRST_YEAR + 1 },
    (_, index) => currentYear - index
  );

  const download = async (file: YearPackFile) => {
    if (isDownloading) return;
    setIsDownloading(true);
    setError(false);
    setMessage("");
    try {
      const downloadYear = year === initialYear ? currentBusinessYear() : year;
      if (downloadYear !== year) setYear(downloadYear);
      setMessage(
        outcomeMessage(await downloadYearPack(downloadYear, file, memberId), downloadYear)
      );
    } catch (downloadError) {
      setError(true);
      setMessage(await yearPackErrorMessage(downloadError));
      requestAnimationFrame(() => announcement.current?.focus());
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <>
      <DialogBody>
        <Select
          value={String(year)}
          onValueChange={(value) => setYear(Number(value))}
          disabled={isDownloading}
        >
          <SelectTrigger className="min-h-11 w-full" aria-label="Reporting year">
            <SelectValue />
          </SelectTrigger>
          <SelectContent onWheel={(event) => event.stopPropagation()}>
            {years.map((option) => (
              <SelectItem key={option} value={String(option)}>
                {option}
                {option === currentYear ? " (year to date)" : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p
          ref={announcement}
          tabIndex={-1}
          aria-live={error ? "assertive" : "polite"}
          role={error ? "alert" : "status"}
          className={`min-h-5 text-sm ${error ? toneTextClass.danger : "text-muted-foreground"}`}
        >
          {message || (isDownloading ? "Preparing the year pack…" : "")}
        </p>
      </DialogBody>
      <DialogFooter>
        {FILES.map((file) => (
          <Button
            key={file}
            type="button"
            variant={file === "zip" ? "default" : "outline"}
            onClick={() => void download(file)}
            aria-disabled={isDownloading}
            aria-busy={isDownloading}
          >
            <Download aria-hidden="true" className="mr-2 h-4 w-4" />
            {`Download ${file.toUpperCase()}`}
          </Button>
        ))}
      </DialogFooter>
    </>
  );
};

/** One year of records, ticket figures and documents for the person whose page is open. */
export const YearPackDialog: React.FC<YearPackDialogProps> = ({
  memberId,
  viewerId,
  memberName,
}) => (
  <Dialog>
    <DialogTrigger asChild>
      <Button variant="outline" size="sm">
        <Download aria-hidden="true" className="mr-2 h-4 w-4" />
        Download year pack
      </Button>
    </DialogTrigger>
    <DialogContent size="lg">
      <DialogHeader>
        <DialogTitle>Download year pack</DialogTitle>
        <DialogDescription>
          {memberId && memberId !== viewerId
            ? `${memberName ?? "This member"}: overtime, standby, leave, ticket figures and approved documents for one year. Private records are not included.`
            : "Your overtime, standby, leave, shared records, ticket figures and documents for one year."}{" "}
          The ZIP holds everything; PDF and XLSX leave the document files out.
        </DialogDescription>
      </DialogHeader>
      <YearPackForm memberId={memberId} />
    </DialogContent>
  </Dialog>
);
