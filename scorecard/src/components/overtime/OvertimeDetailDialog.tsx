import { useEffect, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CopyPlus,
  Pencil,
  RotateCcw,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { copyText } from '@/src/lib/copyText';
import { Button } from '@/src/components/ui/button';
import {
  classifyShiftBand,
  formatDayWithWeekday,
  formatHours,
  formatOvertimeDate,
  getEvidenceTypeLabel,
  getPayrollLabel,
  getShiftBandLabel,
} from '@/src/lib/overtimeUtils';
import { cn } from '@/src/lib/utils';
import type { OvertimeEntry } from '@/src/types/overtime';

interface OvertimeDetailDialogProps {
  entry: OvertimeEntry | null;
  onClose: () => void;
  onEdit: (entry: OvertimeEntry) => void;
  onDuplicate: (entry: OvertimeEntry) => void;
  onApprove: (ids: string[]) => void;
  onReject: (ids: string[], reason?: string) => void;
  onRevertPending: (ids: string[]) => void;
  onDelete: (ids: string[]) => void;
}

const REJECT_PRESETS = ['Missing ticket reference', 'Outside approved window', 'Duplicate entry'];

export function OvertimeDetailDialog({
  entry,
  onClose,
  onEdit,
  onDuplicate,
  onApprove,
  onReject,
  onRevertPending,
  onDelete,
}: OvertimeDetailDialogProps) {
  const [rejectMode, setRejectMode] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  useEffect(() => {
    setRejectMode(false);
    setRejectReason('');
  }, [entry?.id]);

  if (!entry) return null;

  const band = classifyShiftBand(entry.date, entry.startTime, entry.endTime);

  const handleCopyTicket = () => {
    void copyText(entry.ticketId).then((ok) =>
      ok ? toast.success(`Copied ${entry.ticketId}`) : toast.error('Could not copy to clipboard')
    );
  };

  return (
    <DialogPrimitive.Root open={Boolean(entry)} onOpenChange={(o) => !o && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-slate-900/30 backdrop-blur-[1.5px] transition-opacity" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[88vh] w-[calc(100%-1.5rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl shadow-slate-900/15 focus:outline-none"
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <DialogPrimitive.Title className="font-mono text-base font-bold text-slate-900">
                  {entry.client} · {formatHours(entry.hours)}
                </DialogPrimitive.Title>
                <span className="text-slate-300" aria-hidden="true">
                  ·
                </span>
                {entry.status === 'approved' && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    <span>Approved</span>
                  </span>
                )}
                {entry.status === 'pending' && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700">
                    <Clock className="h-3.5 w-3.5 text-amber-600" />
                    <span>Pending</span>
                  </span>
                )}
                {entry.status === 'rejected' && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700">
                    <XCircle className="h-3.5 w-3.5 text-red-600" />
                    <span>Rejected</span>
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                {entry.employeeName} ({entry.employeeHandle}) · {formatDayWithWeekday(entry.date)}
              </p>
            </div>
            <DialogPrimitive.Close
              aria-label="Close modal"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </DialogPrimitive.Close>
          </div>

          {/* Body */}
          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {/* Clean 2x2 Key-Value Metadata Grid */}
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200/80 bg-slate-50/55 p-3.5 text-xs">
              <div>
                <div className="text-[11px] text-slate-500">Date &amp; shift block</div>
                <div className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                  {formatOvertimeDate(entry.date)}
                </div>
                <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {entry.startTime}–{entry.endTime}
                  {entry.overnight ? ' (+1d)' : ''} · {getShiftBandLabel(band)}
                </div>
              </div>

              <div>
                <div className="text-[11px] text-slate-500">Reference / Ticket ID</div>
                <div className="mt-0.5 flex items-center gap-1.5">
                  <span className="font-mono font-semibold text-slate-900">{entry.ticketId}</span>
                  <button
                    type="button"
                    onClick={handleCopyTicket}
                    aria-label="Copy reference"
                    className="rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 cursor-pointer"
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                </div>
                <div className="text-[11px] text-slate-500">
                  {getEvidenceTypeLabel(entry.evidenceType)}
                </div>
              </div>

              <div>
                <div className="text-[11px] text-slate-500">Payroll cycle</div>
                <div className="mt-0.5 font-medium text-slate-900">
                  {getPayrollLabel(entry.payroll)}
                </div>
              </div>

              <div>
                <div className="text-[11px] text-slate-500">Submitted</div>
                <div className="mt-0.5 font-mono text-slate-700 tabular-nums">
                  {entry.submittedAt}
                </div>
                {entry.reviewedBy && (
                  <div className="text-[11px] text-slate-400">Reviewed by {entry.reviewedBy}</div>
                )}
              </div>
            </div>

            {/* Description */}
            <div>
              <div className="text-xs font-semibold text-slate-800">Notes &amp; justification</div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                {entry.description || 'No additional description provided.'}
              </p>
              {entry.status === 'rejected' && entry.rejectionReason && (
                <p className="mt-2 rounded-lg border border-red-200 bg-red-50/70 px-3 py-2 text-xs text-red-800">
                  <strong>Rejection reason:</strong> {entry.rejectionReason}
                </p>
              )}
            </div>

            {/* Pinned Pending Review Actions */}
            {entry.status === 'pending' && (
              <div className="rounded-xl border border-amber-200/90 bg-amber-50/45 p-3.5">
                <div className="text-xs font-semibold text-amber-900">Pending manager approval</div>
                {rejectMode ? (
                  <div className="mt-2.5 space-y-2.5">
                    <div className="flex flex-wrap gap-1.5">
                      {REJECT_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setRejectReason(preset)}
                          className={cn(
                            'rounded-md border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer',
                            rejectReason === preset
                              ? 'border-red-300 bg-red-50 text-red-700'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                          )}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        type="text"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="Optional rejection reason..."
                        autoFocus
                        className="h-8 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-red-500 focus:outline-none"
                      />
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setRejectMode(false)}
                          className="h-8 text-xs"
                        >
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          onClick={() => {
                            onReject([entry.id], rejectReason.trim() || undefined);
                            setRejectMode(false);
                          }}
                          className="h-8 text-xs"
                        >
                          Confirm reject
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 flex items-center justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setRejectMode(true)}
                      className="h-8 gap-1.5 bg-white text-slate-700 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>Reject</span>
                    </Button>
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      onClick={() => onApprove([entry.id])}
                      className="h-8 gap-1.5 px-4"
                    >
                      <Check className="h-3.5 w-3.5 stroke-[2.25]" />
                      <span>Approve</span>
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-5 py-3">
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  onClose();
                  onEdit(entry);
                }}
                className="h-8 gap-1.5 text-xs"
              >
                <Pencil className="h-3.5 w-3.5 text-slate-500" />
                <span>Edit</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  onClose();
                  onDuplicate(entry);
                }}
                className="h-8 gap-1.5 text-xs"
              >
                <CopyPlus className="h-3.5 w-3.5 text-slate-500" />
                <span>Duplicate</span>
              </Button>
              {entry.status !== 'pending' && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => onRevertPending([entry.id])}
                  className="h-8 gap-1.5 text-xs text-slate-600"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reopen</span>
                </Button>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onDelete([entry.id])}
                className="h-8 text-xs text-red-600 hover:bg-red-50 hover:text-red-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={onClose} className="h-8">
                Close
              </Button>
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
