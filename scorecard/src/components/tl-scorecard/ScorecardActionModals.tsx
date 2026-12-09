import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/src/components/ui/button';
import { Checkbox } from '@/src/components/ui/checkbox';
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
import type {
  HrbpMeeting,
  HrbpPartnershipState,
  QuickActionModalType,
  RecordCategory,
  ScorecardMember,
} from '@/src/types/tlScorecard';

interface ScorecardActionModalsProps {
  activeModal: QuickActionModalType;
  preselectedMemberId: string | null;
  editingHrbpMeeting: HrbpMeeting | null;
  members: ScorecardMember[];
  partnership: HrbpPartnershipState;
  recurringSchedule: string;
  onClose: () => void;
  onAddRecord: (payload: {
    category: RecordCategory;
    memberId: string | null;
    typeLabel: string;
    date: string;
    notes: string;
    autoComplete?: boolean;
  }) => void;
  onSaveRecurringSchedule: (schedule: string) => void;
  onSaveHrbpMeeting: (meeting: Omit<HrbpMeeting, 'id'> & { id?: string }) => void;
  onSaveYearEndSummary: (summaryNotes: string) => void;
  onRescheduleHrbp: (newDate: string, cadenceRule: string, reason?: string) => void;
}

const MODAL_COPY: Record<
  Exclude<QuickActionModalType, null | 'visualize'>,
  { title: string; description: string; submitLabel: string }
> = {
  log_meeting: {
    title: 'Log team meeting',
    description: 'Record a 1-on-1 or sync. Syncs directly to Overview compliance, Team roster, and Records.',
    submitLabel: 'Save meeting',
  },
  log_review: {
    title: 'Log monthly management review',
    description: 'Submit a monthly operational summary to Ops / GM leadership.',
    submitLabel: 'Submit review',
  },
  flag_idle: {
    title: 'Flag idle risk',
    description: 'Log bench or low-utilization risk so it surfaces immediately on Risk Radar & Team.',
    submitLabel: 'Flag idle risk',
  },
  flag_absence: {
    title: 'Flag unaddressed absence',
    description: 'Track an employee absence exceeding 5 days requiring TL follow-up.',
    submitLabel: 'Log absence flag',
  },
  nominate_promotion: {
    title: 'Nominate promotion',
    description: 'Record a promotion nomination for HRBP calibration and promotion ratio tracking.',
    submitLabel: 'Submit nomination',
  },
  open_pip: {
    title: 'Open Performance Improvement Plan',
    description: 'Create a structured PIP pending HR approval. Appears immediately in Escalations & Team.',
    submitLabel: 'Open PIP',
  },
  recurring_1on1: {
    title: 'Set recurring 1-on-1 cadence',
    description: 'Configure your default check-in cadence across all direct reports.',
    submitLabel: 'Save schedule',
  },
  log_hrbp_meeting: {
    title: 'Log HRBP cadence meeting',
    description: 'Record notes and follow-ups from your HR Business Partner check-in.',
    submitLabel: 'Save entry',
  },
  hrbp_summary: {
    title: 'Year-end HRBP summary',
    description: 'Log your year-end EPR calibration and retention summary with your HRBP.',
    submitLabel: 'Submit year-end summary',
  },
  hrbp_schedule: {
    title: 'Update HRBP schedule',
    description: 'Change your recurring cadence rule or move this month’s scheduled slot.',
    submitLabel: 'Update schedule',
  },
};

export function ScorecardActionModals({
  activeModal,
  preselectedMemberId,
  editingHrbpMeeting,
  members,
  partnership,
  recurringSchedule,
  onClose,
  onAddRecord,
  onSaveRecurringSchedule,
  onSaveHrbpMeeting,
  onSaveYearEndSummary,
  onRescheduleHrbp,
}: ScorecardActionModalsProps) {
  const isOpen = activeModal !== null && activeModal !== 'visualize';

  const [memberId, setMemberId] = useState<string>(members[0]?.id ?? '');
  const [meetingType, setMeetingType] = useState<string>('1-on-1 · Individual');
  const [date, setDate] = useState<string>('2026-12-09');
  const [title, setTitle] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [sharedNow, setSharedNow] = useState<boolean>(true);
  const [cadenceFrequency, setCadenceFrequency] = useState<string>('Bi-weekly');
  const [cadenceDayTime, setCadenceDayTime] = useState<string>('Tuesdays 10:00');
  const [hrbpRule, setHrbpRule] = useState<string>(partnership.cadenceRule);
  const [rescheduleReason, setRescheduleReason] = useState<string>('');

  useEffect(() => {
    if (!isOpen) return;
    setMemberId(preselectedMemberId ?? members[4]?.id ?? members[0]?.id ?? '');
    setDate(editingHrbpMeeting?.date ?? '2026-12-09');
    setMeetingType('1-on-1 · Individual');
    setTitle(
      editingHrbpMeeting?.title ??
        (activeModal === 'log_hrbp_meeting' ? 'Follow Ups — Monthly HRBP sync' : '')
    );
    setNotes(
      editingHrbpMeeting?.notes ??
        (activeModal === 'hrbp_summary' ? partnership.yearEndSummaryNotes : '')
    );
    setSharedNow(editingHrbpMeeting ? editingHrbpMeeting.notesSharedIn24h : true);

    if (activeModal === 'recurring_1on1') {
      const [freq, dayTime] = recurringSchedule.split(' · ');
      setCadenceFrequency(freq || 'Bi-weekly');
      setCadenceDayTime(dayTime || 'Tuesdays 10:00');
    }

    if (activeModal === 'hrbp_schedule') {
      setDate(partnership.nextSlotDate);
      setHrbpRule(partnership.cadenceRule);
      setRescheduleReason('');
    }
  }, [
    isOpen,
    activeModal,
    preselectedMemberId,
    editingHrbpMeeting,
    members,
    partnership.cadenceRule,
    partnership.nextSlotDate,
    partnership.yearEndSummaryNotes,
    recurringSchedule,
  ]);

  if (!activeModal || activeModal === 'visualize') return null;

  const copy = MODAL_COPY[activeModal];
  const needsMember =
    activeModal === 'log_meeting' ||
    activeModal === 'flag_idle' ||
    activeModal === 'flag_absence' ||
    activeModal === 'nominate_promotion' ||
    activeModal === 'open_pip';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (activeModal === 'log_meeting') {
      onAddRecord({
        category: 'meetings',
        memberId: memberId || null,
        typeLabel: meetingType,
        date,
        notes,
        autoComplete: sharedNow,
      });
    } else if (activeModal === 'log_review') {
      onAddRecord({
        category: 'reviews',
        memberId: null,
        typeLabel: title.trim() || 'Monthly management review',
        date,
        notes,
        autoComplete: true,
      });
    } else if (activeModal === 'flag_idle') {
      onAddRecord({
        category: 'idle_flags',
        memberId: memberId || null,
        typeLabel: 'Idle risk',
        date,
        notes,
        autoComplete: false,
      });
    } else if (activeModal === 'flag_absence') {
      onAddRecord({
        category: 'absences',
        memberId: memberId || null,
        typeLabel: 'Absence > 5d',
        date,
        notes,
        autoComplete: false,
      });
    } else if (activeModal === 'nominate_promotion') {
      onAddRecord({
        category: 'promotions',
        memberId: memberId || null,
        typeLabel: 'Promotion nomination',
        date,
        notes,
        autoComplete: true,
      });
    } else if (activeModal === 'open_pip') {
      onAddRecord({
        category: 'pips',
        memberId: memberId || null,
        typeLabel: 'PIP (Pending HR)',
        date,
        notes,
        autoComplete: false,
      });
    } else if (activeModal === 'recurring_1on1') {
      const nextRule = `${cadenceFrequency} · ${cadenceDayTime.trim() || 'Tuesdays 10:00'}`;
      onSaveRecurringSchedule(nextRule);
      toast.success('Recurring 1-on-1 schedule updated', { description: nextRule });
    } else if (activeModal === 'log_hrbp_meeting') {
      onSaveHrbpMeeting({
        id: editingHrbpMeeting?.id,
        date,
        title: title.trim() || 'Follow Ups — HRBP Cadence',
        notes: notes.trim() || 'Synced on team capacity, EPR milestones, and retention.',
        notesSharedIn24h: sharedNow,
      });
    } else if (activeModal === 'hrbp_summary') {
      onSaveYearEndSummary(notes);
    } else if (activeModal === 'hrbp_schedule') {
      onRescheduleHrbp(date, hrbpRule, rescheduleReason);
    }

    onClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>
            {activeModal === 'log_hrbp_meeting' && editingHrbpMeeting
              ? 'Edit HRBP cadence meeting'
              : copy.title}
          </DialogTitle>
          <DialogDescription>{copy.description}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {needsMember && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">Team member</label>
              <Select value={memberId} onValueChange={setMemberId}>
                <SelectTrigger className="w-full text-xs">
                  <SelectValue placeholder="Select employee" />
                </SelectTrigger>
                <SelectContent>
                  {members.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.name} ({m.employeeCode})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {activeModal === 'log_meeting' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">Meeting type</label>
                <Select value={meetingType} onValueChange={setMeetingType}>
                  <SelectTrigger className="w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1-on-1 · Individual">1-on-1 · Individual</SelectItem>
                    <SelectItem value="Onboarding 1:1">Onboarding 1:1</SelectItem>
                    <SelectItem value="Manager Sync">Manager Sync</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">Date</label>
                <input
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                />
              </div>
            </div>
          )}

          {(activeModal === 'log_review' ||
            activeModal === 'flag_idle' ||
            activeModal === 'flag_absence' ||
            activeModal === 'nominate_promotion' ||
            activeModal === 'open_pip' ||
            activeModal === 'log_hrbp_meeting') && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">Date</label>
                <input
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                />
              </div>
              {(activeModal === 'log_review' || activeModal === 'log_hrbp_meeting') && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">Title</label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={
                      activeModal === 'log_review'
                        ? 'Monthly management review'
                        : 'Follow Ups — Q4 sync'
                    }
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                  />
                </div>
              )}
            </div>
          )}

          {activeModal === 'recurring_1on1' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">Frequency</label>
                <Select value={cadenceFrequency} onValueChange={setCadenceFrequency}>
                  <SelectTrigger className="w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Weekly">Weekly</SelectItem>
                    <SelectItem value="Bi-weekly">Bi-weekly</SelectItem>
                    <SelectItem value="Monthly">Monthly</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">Day &amp; time</label>
                <input
                  type="text"
                  required
                  value={cadenceDayTime}
                  onChange={(e) => setCadenceDayTime(e.target.value)}
                  placeholder="Tuesdays 10:00"
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                />
              </div>
            </div>
          )}

          {activeModal === 'hrbp_schedule' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">Next slot date</label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">Cadence rule</label>
                  <Select value={hrbpRule} onValueChange={setHrbpRule}>
                    <SelectTrigger className="w-full text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Monthly (2nd Thursday)">Monthly (2nd Thursday)</SelectItem>
                      <SelectItem value="Monthly (1st Tuesday)">Monthly (1st Tuesday)</SelectItem>
                      <SelectItem value="Bi-weekly (Thursdays)">Bi-weekly (Thursdays)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Reason for change (optional)
                </label>
                <input
                  type="text"
                  value={rescheduleReason}
                  onChange={(e) => setRescheduleReason(e.target.value)}
                  placeholder="e.g., Year-end release window conflict"
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                />
              </div>
            </div>
          )}

          {activeModal !== 'recurring_1on1' && activeModal !== 'hrbp_schedule' && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">
                {activeModal === 'hrbp_summary' ? 'Year-end calibration summary' : 'Notes & context'}
              </label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Key outcomes, follow-ups, or supporting evidence..."
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
              />
            </div>
          )}

          {(activeModal === 'log_meeting' || activeModal === 'log_hrbp_meeting') && (
            <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
              <Checkbox
                checked={sharedNow}
                onCheckedChange={(checked) => setSharedNow(Boolean(checked))}
              />
              <span>
                {activeModal === 'log_meeting'
                  ? 'Mark meeting notes as shared with employee'
                  : 'Notes shared with HRBP within 24 hours'}
              </span>
            </label>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm">
              {copy.submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
