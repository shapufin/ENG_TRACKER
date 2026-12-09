import { csvCell } from './csvSafe';
import type {
  EvidenceType,
  OvertimeEntry,
  PayrollMonth,
  ShiftBand,
} from '@/src/types/overtime';

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Format YYYY-MM-DD -> DD/MM/YYYY */
export function formatOvertimeDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

/** Format YYYY-MM-DD -> "Mon, 16 Nov" */
export function formatDayWithWeekday(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  const dateObj = new Date(Date.UTC(y, m - 1, d));
  const wd = SHORT_WEEKDAYS[dateObj.getUTCDay()];
  const mon = SHORT_MONTHS[m - 1] ?? '';
  return `${wd}, ${String(d).padStart(2, '0')} ${mon}`;
}

/** Format hours cleanly (e.g., 1 -> "1h", 1.5 -> "1.5h", 2.25 -> "2.25h") */
export function formatHours(hours: number): string {
  const rounded = Math.round(hours * 100) / 100;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1).replace(/\.0$/, '')}h`;
}

/** Parse HH:MM to total minutes from 00:00 */
export function parseTimeToMinutes(hhmm: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

/** Add hours to HH:MM string (wraps cleanly across midnight) */
export function addHoursToTime(hhmm: string, hoursToAdd: number): string {
  const mins = parseTimeToMinutes(hhmm);
  if (mins === null) return '';
  const total = (mins + Math.round(hoursToAdd * 60)) % (24 * 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Calculate shift duration in hours from startTime and endTime (HH:MM).
 * Automatically handles overnight rollover when endTime <= startTime (e.g., 23:00 -> 01:00 = 2h).
 */
export function calculateShiftDuration(
  startTime: string,
  endTime: string
): { hours: number; overnight: boolean } | null {
  const start = parseTimeToMinutes(startTime);
  const end = parseTimeToMinutes(endTime);
  if (start === null || end === null) return null;
  if (start === end) return null;
  if (end > start) {
    return {
      hours: Math.round(((end - start) / 60) * 100) / 100,
      overnight: false,
    };
  }
  const overnightMins = 24 * 60 - start + end;
  return {
    hours: Math.round((overnightMins / 60) * 100) / 100,
    overnight: true,
  };
}

/** Detect whether a shift is weekend, night (22:00-06:00), or daytime */
export function classifyShiftBand(dateIso: string, startTime: string, endTime: string): ShiftBand {
  const [y, m, d] = dateIso.split('-').map(Number);
  if (y && m && d) {
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    if (dow === 0 || dow === 6) return 'weekend';
  }
  const start = parseTimeToMinutes(startTime);
  const end = parseTimeToMinutes(endTime);
  if (start !== null && end !== null) {
    // Night band: starts at/after 22:00, starts before 06:00, or rolls past midnight
    if (start >= 22 * 60 || start < 6 * 60 || end < start || end > 22 * 60) {
      return 'night';
    }
  }
  return 'day';
}

/** Check if two time blocks on the same date overlap */
export function timeBlocksOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string
): boolean {
  const sA = parseTimeToMinutes(startA);
  const eA = parseTimeToMinutes(endA);
  const sB = parseTimeToMinutes(startB);
  const eB = parseTimeToMinutes(endB);
  if (sA === null || eA === null || sB === null || eB === null) return false;
  const endNormA = eA <= sA ? eA + 24 * 60 : eA;
  const endNormB = eB <= sB ? eB + 24 * 60 : eB;
  return sA < endNormB && sB < endNormA;
}

export function getEvidenceTypeLabel(type: EvidenceType): string {
  switch (type) {
    case 'ticket':
      return 'Ticket / INC';
    case 'request':
      return 'Request / RN';
    case 'email_call':
      return 'Email / Call';
    case 'other':
      return 'Other';
  }
}

export function getEvidencePlaceholder(type: EvidenceType): string {
  switch (type) {
    case 'ticket':
      return 'e.g. INC0111510';
    case 'request':
      return 'e.g. RN:12856437';
    case 'email_call':
      return 'e.g. Escalation call with NOC / email subject';
    case 'other':
      return 'Reference ID, log link, or supporting note';
  }
}

export function getPayrollLabel(payroll: PayrollMonth): string {
  return payroll === 'same_month' ? 'Same month' : 'Next month';
}

export function getShiftBandLabel(band: ShiftBand): string {
  switch (band) {
    case 'weekend':
      return 'Weekend';
    case 'night':
      return 'Night';
    case 'day':
      return 'Standard';
  }
}

/** Export overtime entries as CSV */
export function exportOvertimeCsv(entries: OvertimeEntry[], filename: string) {
  const headers = [
    'ID',
    'Date',
    'Employee',
    'Handle',
    'Client',
    'Evidence Type',
    'Ticket / Ref',
    'Start Time',
    'End Time',
    'Hours',
    'Payroll',
    'Status',
    'Description',
  ];

  const escapeCell = csvCell;

  const rows = entries.map((e) => [
    e.id,
    formatOvertimeDate(e.date),
    e.employeeName,
    e.employeeHandle,
    e.client,
    getEvidenceTypeLabel(e.evidenceType),
    e.ticketId,
    e.startTime,
    e.endTime,
    e.hours,
    getPayrollLabel(e.payroll),
    e.status,
    e.description,
  ]);

  const csv = [headers, ...rows].map((row) => row.map(escapeCell).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/** Export overtime entries as formatted JSON */
export function exportOvertimeJson(entries: OvertimeEntry[], filename: string) {
  const json = JSON.stringify(entries, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
