import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { csvCell } from '@/src/lib/csvSafe';
import type { LeaveEmployee, LeaveRecord, LeaveType } from '@/src/types/leaveRequests';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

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

const FULL_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function formatDateDisplay(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const [year, month, day] = parts;
  return `${day}/${month}/${year}`;
}

export function formatCompactRange(startIso: string, endIso: string): string {
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  if (!sy || !sm || !sd) return startIso;
  const sMonth = SHORT_MONTHS[sm - 1] ?? '';
  const eMonth = SHORT_MONTHS[(em || sm) - 1] ?? '';
  const sDay = String(sd).padStart(2, '0');
  const eDay = String(ed || sd).padStart(2, '0');

  if (startIso === endIso) {
    return `${sDay} ${sMonth} ${sy}`;
  }
  if (sy === ey && sm === em) {
    return `${sDay}–${eDay} ${sMonth} ${sy}`;
  }
  if (sy === ey) {
    return `${sDay} ${sMonth} – ${eDay} ${eMonth} ${sy}`;
  }
  return `${sDay} ${sMonth} ${sy} – ${eDay} ${eMonth} ${ey}`;
}

export function formatMonthHeading(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return monthKey;
  return `${FULL_MONTHS[m - 1]} ${y}`;
}

export function getLeaveTypeLabel(type: LeaveType): string {
  if (type === 'vacation') return 'Vacation';
  if (type === 'sick') return 'Sick Leave';
  return 'Recovery Holiday';
}

export function getLeaveTypeShort(type: LeaveType): string {
  if (type === 'vacation') return 'vac';
  if (type === 'sick') return 'sick';
  return 'rec';
}

export function rangesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string
): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

/**
 * Parses verbose ERP import strings like "Imported from SIIWEB (Code 41 - Absences for vacations)"
 * so the UI can display compact quiet metadata instead of repeating a wall of boilerplate prose.
 */
export function parseLeaveReason(reason?: string, importSource?: string): {
  sourceTag: string | null;
  customNote: string | null;
} {
  if (importSource) {
    const trimmed = reason?.trim() || '';
    const isBoilerplate = /^Imported from SIIWEB/i.test(trimmed);
    return {
      sourceTag: importSource,
      customNote: isBoilerplate || !trimmed ? null : trimmed,
    };
  }

  if (!reason || !reason.trim()) {
    return { sourceTag: null, customNote: null };
  }

  const siiwebMatch = reason.match(/Imported from SIIWEB\s*\((Code\s*\d+)[^)]*\)/i);
  if (siiwebMatch) {
    return {
      sourceTag: `SIIWEB · ${siiwebMatch[1]}`,
      customNote: null,
    };
  }

  return {
    sourceTag: null,
    customNote: reason.trim(),
  };
}

export function countWorkingDays(startIso: string, endIso: string): number {
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  if (!sy || !ey) return 1;
  const start = new Date(Date.UTC(sy, (sm || 1) - 1, sd || 1));
  const end = new Date(Date.UTC(ey, (em || 1) - 1, ed || 1));
  if (end < start) return 1;
  let count = 0;
  const cursor = new Date(start.getTime());
  while (cursor <= end) {
    const day = cursor.getUTCDay();
    if (day !== 0 && day !== 6) count += 1;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return Math.max(1, count);
}

export function exportLeaveRequestsCsv(
  records: LeaveRecord[],
  employeesById: Record<string, LeaveEmployee>,
  filename: string
): void {
  const headers = [
    'Request ID',
    'Employee',
    'Handle',
    'Team',
    'Manager',
    'Line Manager',
    'Type',
    'Start Date',
    'End Date',
    'Days',
    'Status',
    'Balance Left (d)',
    'Source / Notes',
  ];

  const escapeCell = csvCell;

  const rows = records.map((rec) => {
    const emp = employeesById[rec.employeeId];
    return [
      rec.id,
      emp?.name ?? rec.employeeId,
      emp?.handle ?? '',
      emp?.team ?? '',
      emp?.manager ?? '',
      emp?.lineManager ?? '',
      getLeaveTypeLabel(rec.type),
      formatDateDisplay(rec.startDate),
      formatDateDisplay(rec.endDate),
      rec.days,
      rec.status,
      emp?.balanceLeft ?? '',
      rec.reason ?? rec.importSource ?? '',
    ];
  });

  const csvContent = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => r.map(escapeCell).join(',')),
  ].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
