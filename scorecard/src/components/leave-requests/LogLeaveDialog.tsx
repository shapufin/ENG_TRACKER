import { useId, useMemo, useState } from 'react';
import { AlertTriangle, Calendar, Users } from 'lucide-react';
import { Button } from '@/src/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/src/components/ui/select';
import { countWorkingDays, formatCompactRange, rangesOverlap } from '@/src/lib/utils';
import type { LeaveEmployee, LeaveRecord, LeaveType } from '@/src/types/leaveRequests';

interface LogLeaveDialogProps {
  open: boolean;
  employees: LeaveEmployee[];
  records: LeaveRecord[];
  onClose: () => void;
  onSubmit: (payload: {
    employeeId: string;
    type: LeaveType;
    startDate: string;
    endDate: string;
    reason: string;
  }) => void;
}

export function LogLeaveDialog({
  open,
  employees,
  records,
  onClose,
  onSubmit,
}: LogLeaveDialogProps) {
  const [employeeId, setEmployeeId] = useState(employees[0]?.id ?? 'emp-ip');
  const [type, setType] = useState<LeaveType>('vacation');
  const [startDate, setStartDate] = useState('2026-12-28');
  const [endDate, setEndDate] = useState('2026-12-30');
  const [reason, setReason] = useState('');
  const fieldId = useId();

  const selectedEmployee = employees.find((e) => e.id === employeeId) ?? employees[0];
  const safeEnd = endDate >= startDate ? endDate : startDate;
  const workingDays = useMemo(() => countWorkingDays(startDate, safeEnd), [startDate, safeEnd]);

  const teamOverlaps = useMemo(() => {
    if (!selectedEmployee) return [];
    const empById = new Map(employees.map((e) => [e.id, e]));
    return records.filter((rec) => {
      if (rec.employeeId === selectedEmployee.id || rec.status === 'rejected') return false;
      const peer = empById.get(rec.employeeId);
      if (!peer || peer.team !== selectedEmployee.team) return false;
      return rangesOverlap(startDate, safeEnd, rec.startDate, rec.endDate);
    });
  }, [records, employees, selectedEmployee, startDate, safeEnd]);

  const exceedsBalance =
    selectedEmployee && type === 'vacation' && workingDays > selectedEmployee.balanceLeft;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit({ employeeId, type, startDate, endDate: safeEnd, reason });
    setReason('');
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Log leave request</DialogTitle>
          <DialogDescription>
            Submit a new leave entry on behalf of an employee with live balance and team coverage
            checks.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor={`${fieldId}-employee`} className="mb-1.5 block text-xs font-medium text-slate-600">Employee</label>
              <Select value={employeeId} onValueChange={setEmployeeId}>
                <SelectTrigger id={`${fieldId}-employee`} className="w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {employees.map((emp) => (
                    <SelectItem key={emp.id} value={emp.id}>
                      {emp.name} ({emp.balanceLeft}d left)
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <label htmlFor={`${fieldId}-type`} className="mb-1.5 block text-xs font-medium text-slate-600">
                Leave type
              </label>
              <Select value={type} onValueChange={(v) => setType(v as LeaveType)}>
                <SelectTrigger id={`${fieldId}-type`} className="w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="vacation">Vacation</SelectItem>
                  <SelectItem value="sick">Sick Leave</SelectItem>
                  <SelectItem value="recovery">Recovery Holiday</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor={`${fieldId}-start`} className="mb-1.5 block text-xs font-medium text-slate-600">
                Start date
              </label>
              <input
                id={`${fieldId}-start`}
                type="date"
                required
                value={startDate}
                onChange={(e) => {
                  const val = e.target.value;
                  setStartDate(val);
                  if (endDate < val) setEndDate(val);
                }}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-800 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
            </div>

            <div>
              <label htmlFor={`${fieldId}-end`} className="mb-1.5 block text-xs font-medium text-slate-600">End date</label>
              <input
                id={`${fieldId}-end`}
                type="date"
                required
                min={startDate}
                value={safeEnd}
                onChange={(e) => setEndDate(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-800 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
            </div>
          </div>

          {/* Live Working Days + Balance Preview */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-xs">
            <span className="inline-flex items-center gap-1.5 text-slate-600">
              <Calendar className="h-3.5 w-3.5 text-slate-400" />
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {workingDays} working {workingDays === 1 ? 'day' : 'days'}
              </span>
              <span className="text-slate-400">
                ({formatCompactRange(startDate, safeEnd).replace(/ \d{4}$/, '')})
              </span>
            </span>
            {selectedEmployee && (
              <span className="font-mono text-slate-600 tabular-nums">
                Balance: <strong>{selectedEmployee.balanceLeft}d</strong>
              </span>
            )}
          </div>

          {exceedsBalance && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50/70 p-3 text-xs text-red-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>
                Requested {workingDays}d exceeds {selectedEmployee.name}&apos;s remaining{' '}
                {selectedEmployee.balanceLeft}d vacation balance.
              </span>
            </div>
          )}

          {teamOverlaps.length > 0 && selectedEmployee && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900">
              <Users className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>
                {teamOverlaps.length} teammate{teamOverlaps.length === 1 ? '' : 's'} in{' '}
                <strong className="font-mono">{selectedEmployee.team}</strong> already scheduled off
                during these dates.
              </span>
            </div>
          )}

          <div>
            <label htmlFor={`${fieldId}-reason`} className="mb-1.5 block text-xs font-medium text-slate-600">
              Notes / handoff reason
            </label>
            <textarea
              id={`${fieldId}-reason`}
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Optional coverage handoff notes..."
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="default" size="sm">
              Submit leave request
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
