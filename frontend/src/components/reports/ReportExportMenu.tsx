import React, { useRef, useState } from "react";
import {
  FileSpreadsheet,
  FileText,
  Calendar,
  Clock,
  Wallet,
  Download,
  ChevronDown,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DateRangePicker } from "@/components/ui/DateRangePicker";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toneTextClass } from "@/components/ui/tone";
import { toLocalISODate } from "@/lib/date-format-utils";
import { downloadBlobResponse } from "@/lib/download";
import { handleApiError } from "@/lib/error-handler";
import { exportService } from "@/services/exportService";
import { reportService } from "@/services/reportService";

type ExportChoice = "work-date" | "payroll" | "pending" | "leave" | "pdf";

const CHOICES: Record<
  ExportChoice,
  { label: string; hint: string; icon: typeof Clock; tone: string; description: string }
> = {
  "work-date": {
    label: "Export by Work Date",
    hint: "Approved OT & Standby",
    icon: FileSpreadsheet,
    tone: "text-primary",
    description: "Approved Overtime and Standby records with per-Manager sheet separation.",
  },
  payroll: {
    label: "Export by Payroll Period",
    hint: "Carryover-aware reconciliation",
    icon: Wallet,
    tone: toneTextClass.accent,
    description:
      "Approved Overtime and Standby filtered by processing period, not work date. Late entries carried over to a later month appear under that month.",
  },
  pending: {
    label: "Export Pending (by Work Date)",
    hint: "Awaiting approval only",
    icon: Clock,
    tone: toneTextClass.warning,
    description: "Pending Overtime and Standby records with per-Manager sheet separation.",
  },
  leave: {
    label: "Export Leave",
    hint: "Approved absences",
    icon: Calendar,
    tone: toneTextClass.success,
    description: "Approved leave records with per-Manager sheet separation.",
  },
  pdf: {
    label: "PDF report",
    hint: "Summary, trend and rankings",
    icon: FileText,
    tone: toneTextClass.info,
    description:
      "A printable summary: totals, monthly trend, insights, Top Managers and the leave list.",
  },
};
const EXCEL_CHOICES: ExportChoice[] = ["work-date", "payroll", "pending", "leave"];

interface ReportExportFilters {
  italian_tl_ids?: string;
  albanian_tl_ids?: string;
  workspace_ids?: string;
  team_ids?: string;
  /** Narrows an HR holder to their own team (Team Overview). */
  team_only?: boolean;
}

interface ReportExportMenuProps {
  start: string;
  end: string;
  filters?: ReportExportFilters;
  /** Let the dialog change the dates, seeded from `start`/`end` each time it opens. */
  editableDates?: boolean;
  /** `<li>` lines describing what the caller's filters send. */
  summary?: React.ReactNode;
  triggerSize?: "control" | "control-sm";
}

async function download(choice: ExportChoice, params: Record<string, unknown>) {
  if (choice === "pdf") {
    const { blob, filename } = await exportService.renderPdf("hr.report", params);
    downloadBlobResponse(blob, filename);
    return;
  }
  const blob =
    choice === "leave"
      ? await reportService.exportLeave(params)
      : choice === "payroll"
        ? await reportService.exportPayrollOTStandby({ ...params, status: "approved" })
        : await reportService.exportOTStandby({
            ...params,
            status: choice === "pending" ? "pending" : "approved",
          });
  const kind = {
    "work-date": "ot_standby",
    payroll: "ot_standby_payroll",
    pending: "ot_standby_pending",
    leave: "leave",
  }[choice];
  const prefix = params.team_only ? "team_" : "";
  downloadBlobResponse(blob, `${prefix}${kind}_export_${toLocalISODate(new Date())}.xlsx`);
}

/** The report export menu and its confirm dialog, shared by HR Reports and Team Overview. */
export const ReportExportMenu: React.FC<ReportExportMenuProps> = ({
  start,
  end,
  filters,
  editableDates = false,
  summary,
  triggerSize = "control",
}) => {
  const [choice, setChoice] = useState<ExportChoice | null>(null);
  const [open, setOpen] = useState(false);
  const [range, setRange] = useState({ from: start, to: end });
  const [loading, setLoading] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  // The dialog waits for the menu to finish closing: two focus traps at once leave the page
  // unclickable until a reload (workflow-invariants item 94d).
  const pending = useRef<ExportChoice | null>(null);
  // A cancelled export keeps running: only the dialog that started it may react to its end.
  const attempt = useRef(0);

  const { from, to } = editableDates ? range : { from: start, to: end };
  const pdfNeedsDates = choice === "pdf" && (!from || !to);

  const openDialog = (next: ExportChoice) => {
    attempt.current += 1;
    setLoading(false);
    setChoice(next);
    setRange({ from: start, to: end });
    setOpen(true);
  };

  const handleExport = async () => {
    if (!choice) return;
    const mine = ++attempt.current;
    setLoading(true);
    try {
      await download(choice, {
        start_date: from || undefined,
        end_date: to || undefined,
        ...filters,
      });
      if (attempt.current === mine) setOpen(false);
    } catch (error) {
      handleApiError(error);
    } finally {
      if (attempt.current === mine) setLoading(false);
    }
  };

  const item = (key: ExportChoice) => {
    const { label, hint, icon: Icon, tone } = CHOICES[key];
    return (
      <DropdownMenuItem
        key={key}
        onSelect={() => {
          pending.current = key;
        }}
        className="flex items-start gap-2.5 py-2"
      >
        <Icon className={`${tone} mt-0.5 h-4 w-4 shrink-0`} />
        <div className="min-w-0">
          <div className="text-sm font-medium">{label}</div>
          <div className="text-muted-foreground text-xs">{hint}</div>
        </div>
      </DropdownMenuItem>
    );
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button ref={trigger} variant="outline" size={triggerSize} className="gap-2">
            <Download className="h-4 w-4" aria-hidden="true" />
            Export
            <ChevronDown className="text-muted-foreground h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="w-64"
          onCloseAutoFocus={(e) => {
            const next = pending.current;
            if (!next) return;
            pending.current = null;
            e.preventDefault();
            openDialog(next);
          }}
        >
          <DropdownMenuLabel className="text-muted-foreground text-xs font-medium">
            Export Excel (.xlsx)
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {EXCEL_CHOICES.map(item)}
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="text-muted-foreground text-xs font-medium">
            Export PDF
          </DropdownMenuLabel>
          {item("pdf")}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={open} onOpenChange={setOpen}>
        {choice && (
          <DialogContent
            size="md"
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              trigger.current?.focus();
            }}
          >
            <DialogHeader>
              <DialogTitle>
                {choice === "pdf" ? "Export PDF report" : CHOICES[choice].label}
              </DialogTitle>
              <DialogDescription>{CHOICES[choice].description}</DialogDescription>
            </DialogHeader>
            <DialogBody className="space-y-4">
              {summary && (
                <div className="text-muted-foreground text-sm">
                  Using current filter settings:
                  <ul className="mt-2 list-inside list-disc space-y-1">
                    <li>
                      Date range: {from || "All"} to {to || "All"}
                    </li>
                    {summary}
                  </ul>
                </div>
              )}
              {editableDates && (
                <div className="space-y-1.5">
                  <p className="text-muted-foreground text-sm">
                    Your team, plus records you approved. The table's search, status, team and
                    ticked rows are not applied.
                  </p>
                  <DateRangePicker
                    from={from}
                    to={to}
                    onChange={setRange}
                    placeholder="All dates"
                    ariaLabel="Export date range"
                  />
                </div>
              )}
              {pdfNeedsDates && (
                <p className="text-muted-foreground text-sm">
                  The PDF report needs a start and an end date.
                </p>
              )}
            </DialogBody>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button onClick={() => void handleExport()} disabled={loading || pdfNeedsDates}>
                {loading ? "Exporting..." : "Export"}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
};
