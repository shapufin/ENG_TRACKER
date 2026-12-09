import { useEffect, useMemo, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { AlertTriangle, Clock, Moon, Sun, X } from 'lucide-react';
import { Button } from '@/src/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/src/components/ui/select';
import { OVERTIME_CLIENTS } from '@/src/data/mockOvertimeData';
import {
  addHoursToTime,
  calculateShiftDuration,
  classifyShiftBand,
  formatDayWithWeekday,
  formatHours,
  getEvidencePlaceholder,
  getEvidenceTypeLabel,
  getShiftBandLabel,
} from '@/src/lib/overtimeUtils';
import { cn } from '@/src/lib/utils';
import type {
  EvidenceType,
  OvertimeEntry,
  OvertimeFormPayload,
  PayrollMonth,
} from '@/src/types/overtime';

interface OvertimeEntryModalProps {
  open: boolean;
  editingEntry: OvertimeEntry | null;
  duplicateSource: OvertimeEntry | null;
  findSameDayOverlaps: (
    date: string,
    startTime: string,
    endTime: string,
    excludeId?: string
  ) => OvertimeEntry[];
  onClose: () => void;
  onSubmit: (payload: OvertimeFormPayload) => boolean;
}

const DURATION_PRESETS = [1, 1.5, 2, 3, 4];
const EVIDENCE_TYPES: EvidenceType[] = ['ticket', 'request', 'email_call', 'other'];

export function OvertimeEntryModal({
  open,
  editingEntry,
  duplicateSource,
  findSameDayOverlaps,
  onClose,
  onSubmit,
}: OvertimeEntryModalProps) {
  const [client, setClient] = useState<string>('SIAE');
  const [date, setDate] = useState<string>('2026-11-18');
  const [startTime, setStartTime] = useState<string>('22:00');
  const [endTime, setEndTime] = useState<string>('23:00');
  const [evidenceType, setEvidenceType] = useState<EvidenceType>('ticket');
  const [ticketId, setTicketId] = useState<string>('');
  const [payroll, setPayroll] = useState<PayrollMonth>('same_month');
  const [description, setDescription] = useState<string>('');

  const isEditing = Boolean(editingEntry);

  // Sync form fields whenever modal opens or target entry changes
  useEffect(() => {
    if (!open) return;
    if (editingEntry) {
      setClient(editingEntry.client);
      setDate(editingEntry.date);
      setStartTime(editingEntry.startTime);
      setEndTime(editingEntry.endTime);
      setEvidenceType(editingEntry.evidenceType);
      setTicketId(editingEntry.ticketId);
      setPayroll(editingEntry.payroll);
      setDescription(editingEntry.description);
    } else if (duplicateSource) {
      setClient(duplicateSource.client);
      setDate(duplicateSource.date);
      setStartTime(duplicateSource.endTime);
      setEndTime(addHoursToTime(duplicateSource.endTime, duplicateSource.hours) || '23:00');
      setEvidenceType(duplicateSource.evidenceType);
      setTicketId('');
      setPayroll(duplicateSource.payroll);
      setDescription(duplicateSource.description);
    } else {
      setClient('SIAE');
      setDate('2026-11-18');
      setStartTime('22:00');
      setEndTime('23:00');
      setEvidenceType('ticket');
      setTicketId('');
      setPayroll('same_month');
      setDescription('');
    }
  }, [open, editingEntry, duplicateSource]);

  const duration = useMemo(
    () => calculateShiftDuration(startTime, endTime),
    [startTime, endTime]
  );

  const shiftBand = useMemo(
    () => classifyShiftBand(date, startTime, endTime),
    [date, startTime, endTime]
  );

  const overlaps = useMemo(() => {
    if (!duration) return [];
    return findSameDayOverlaps(date, startTime, endTime, editingEntry?.id);
  }, [date, startTime, endTime, duration, editingEntry?.id, findSameDayOverlaps]);

  const applyDurationPreset = (hrs: number) => {
    const baseStart = startTime || '22:00';
    if (!startTime) setStartTime(baseStart);
    const computedEnd = addHoursToTime(baseStart, hrs);
    if (computedEnd) setEndTime(computedEnd);
  };

  const handleSubmit = (keepOpen: boolean) => {
    if (!client || !date || !duration) return;
    const ok = onSubmit({
      id: editingEntry?.id,
      client,
      date,
      startTime,
      endTime,
      evidenceType,
      ticketId,
      payroll,
      description,
    });
    if (!ok) return;

    if (keepOpen && !isEditing) {
      // Shift start time forward to previous end time for effortless same-day multi-block entry
      const nextStart = endTime;
      const nextEnd = addHoursToTime(nextStart, 1) || '00:00';
      setStartTime(nextStart);
      setEndTime(nextEnd);
      setTicketId('');
      setDescription('');
    } else {
      onClose();
    }
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-slate-900/30 backdrop-blur-[1.5px] transition-opacity" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[90vh] w-[calc(100%-1.5rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl shadow-slate-900/15 focus:outline-none"
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
            <div>
              <DialogPrimitive.Title className="text-base font-bold text-slate-900">
                {isEditing ? 'Edit Overtime Entry' : 'New Overtime'}
              </DialogPrimitive.Title>
              <p className="mt-0.5 text-xs text-slate-500">
                {isEditing
                  ? 'Update shift window, client attribution, or supporting ticket reference.'
                  : 'Record overtime hours, shift window, and supporting ticket or call evidence.'}
              </p>
            </div>
            <DialogPrimitive.Close
              aria-label="Close modal"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </DialogPrimitive.Close>
          </div>

          {/* Form Body */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSubmit(false);
            }}
            className="flex flex-1 flex-col overflow-hidden"
          >
            <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
              {/* Section 1: Shift & Client */}
              <div className="space-y-3.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-800">Shift &amp; client</h3>
                  {date && (
                    <span className="font-mono text-[11px] text-slate-400">
                      {formatDayWithWeekday(date)}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-600">
                      Client <span className="text-red-500">*</span>
                    </label>
                    <Select value={client} onValueChange={setClient}>
                      <SelectTrigger className="w-full text-xs font-medium">
                        <SelectValue placeholder="Select client" />
                      </SelectTrigger>
                      <SelectContent>
                        {OVERTIME_CLIENTS.map((c) => (
                          <SelectItem key={c} value={c}>
                            {c}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-600">
                      Date <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="date"
                      required
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 transition-colors hover:border-slate-300 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                    />
                  </div>
                </div>

                {/* Start / End Time + Quick Duration Buttons */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-4">
                    <label className="mb-1.5 block text-xs font-medium text-slate-600">
                      Start time <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="time"
                      required
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 transition-colors hover:border-slate-300 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                    />
                  </div>

                  <div className="sm:col-span-4">
                    <label className="mb-1.5 block text-xs font-medium text-slate-600">
                      End time <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="time"
                      required
                      value={endTime}
                      onChange={(e) => setEndTime(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 transition-colors hover:border-slate-300 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                    />
                  </div>

                  <div className="col-span-2 sm:col-span-4">
                    <span className="mb-1.5 block text-xs font-medium text-slate-600">
                      Quick duration
                    </span>
                    <div className="grid grid-cols-5 gap-1">
                      {DURATION_PRESETS.map((hrs) => {
                        const isMatch = duration?.hours === hrs;
                        return (
                          <button
                            key={hrs}
                            type="button"
                            onClick={() => applyDurationPreset(hrs)}
                            className={cn(
                              'h-9 rounded-lg border font-mono text-[11px] font-medium transition-colors cursor-pointer',
                              isMatch
                                ? 'border-blue-300 bg-blue-50 text-blue-700'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                            )}
                          >
                            +{hrs}h
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Live Shift Calculation + Payroll Strip (replaces dead disabled Hours input) */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2 tabular-nums">
                    <Clock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    {duration ? (
                      <>
                        <span className="font-mono text-sm font-bold text-slate-900">
                          {formatHours(duration.hours)}
                        </span>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="inline-flex items-center gap-1 text-slate-600">
                          {shiftBand === 'night' ? (
                            <Moon className="h-3 w-3 text-slate-500" />
                          ) : (
                            <Sun className="h-3 w-3 text-slate-500" />
                          )}
                          <span>{getShiftBandLabel(shiftBand)} shift</span>
                        </span>
                        {duration.overnight && (
                          <>
                            <span className="text-slate-300" aria-hidden="true">
                              ·
                            </span>
                            <span className="font-medium text-blue-700">Crosses midnight (+1d)</span>
                          </>
                        )}
                      </>
                    ) : (
                      <span className="text-slate-400">Enter start &amp; end time to calculate</span>
                    )}
                  </div>

                  {/* Compact Payroll Period Switcher */}
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-slate-500">Payroll:</span>
                    <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 text-[11px]">
                      {(
                        [
                          { id: 'same_month', label: 'Same month' },
                          { id: 'next_month', label: 'Next month' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setPayroll(opt.id)}
                          className={cn(
                            'rounded px-2 py-0.5 font-medium transition-colors cursor-pointer whitespace-nowrap',
                            payroll === opt.id
                              ? 'bg-slate-900 text-white'
                              : 'text-slate-500 hover:text-slate-900'
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Live Same-Day Time Overlap Warning */}
                {overlaps.length > 0 && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                    <span>
                      <strong>Overlapping block detected:</strong> You already logged{' '}
                      {overlaps
                        .map((o) => `${o.client} (${o.startTime}–${o.endTime}, ${o.ticketId})`)
                        .join(', ')}{' '}
                      on this date.
                    </span>
                  </div>
                )}
              </div>

              {/* Section 2: Evidence & Notes */}
              <div className="space-y-3.5 border-t border-slate-100 pt-4">
                <h3 className="text-xs font-semibold text-slate-800">Evidence &amp; notes</h3>

                <div>
                  <span className="mb-1.5 block text-xs font-medium text-slate-600">
                    Evidence type
                  </span>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    {EVIDENCE_TYPES.map((type) => {
                      const isActive = evidenceType === type;
                      return (
                        <button
                          key={type}
                          type="button"
                          onClick={() => setEvidenceType(type)}
                          className={cn(
                            'h-8 rounded-lg border px-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                            isActive
                              ? 'border-blue-300 bg-blue-50 text-blue-700'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                          )}
                        >
                          {getEvidenceTypeLabel(type)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-600">
                    Reference / Ticket ID
                  </label>
                  <input
                    type="text"
                    value={ticketId}
                    onChange={(e) => setTicketId(e.target.value)}
                    placeholder={getEvidencePlaceholder(evidenceType)}
                    className={cn(
                      'h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 transition-colors hover:border-slate-300 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15',
                      (evidenceType === 'ticket' || evidenceType === 'request') && 'font-mono'
                    )}
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-600">
                    Description
                  </label>
                  <textarea
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Summary of incident response, maintenance task, or client request..."
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 transition-colors hover:border-slate-300 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                  />
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-5 py-3">
              <Button type="button" variant="outline" size="sm" onClick={onClose}>
                Cancel
              </Button>

              <div className="flex items-center gap-2">
                {!isEditing && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!duration}
                    onClick={() => handleSubmit(true)}
                  >
                    Save &amp; add another
                  </Button>
                )}
                <Button type="submit" variant="primary" size="sm" disabled={!duration}>
                  {isEditing ? 'Save changes' : 'Save entry'}
                </Button>
              </div>
            </div>
          </form>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
