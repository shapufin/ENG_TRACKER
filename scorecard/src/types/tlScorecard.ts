export type ScorecardTab = 'overview' | 'team' | 'records' | 'partnership';

export type RecordCategory =
  | 'meetings'
  | 'idle_flags'
  | 'absences'
  | 'reviews'
  | 'promotions'
  | 'pips';

export type RecordState = 'needs_attention' | 'completed';

export type SeniorityLevel = 'unset' | 'junior' | 'mid' | 'senior';

export type EprStage = 'goals' | 'mid_year' | 'final_review' | 'completed';

export interface ScorecardMember {
  id: string;
  employeeCode: string;
  name: string;
  initials: string;
  email: string;
  seniority: SeniorityLevel;
  leaveDaysTaken: number;
  eprStepsDone: number; // 0..3
  eprStage: EprStage;
  confirmedGoals: number;
  totalGoals: number;
  nextOneOnOneDate: string; // YYYY-MM-DD
  oneOnOneStatus: 'due_today' | 'upcoming' | 'met' | 'overdue';
  monthlyWageLeke: number;
  oneOnOneMetThisMonth: boolean;
}

export interface ScorecardRecord {
  id: string;
  category: RecordCategory;
  date: string; // YYYY-MM-DD
  typeLabel: string; // e.g. "1-on-1 · Individual", "Monthly review", "Idle risk"
  memberId: string | null;
  memberName: string;
  memberInitials: string;
  notes: string;
  state: RecordState;
  stateLabel: string; // e.g. "Not shared", "Shared", "Open", "Resolved"
}

export interface HrbpMeeting {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  notes: string;
  notesSharedIn24h: boolean;
}

export interface HrbpPartnershipState {
  partnerName: string;
  partnerInitials: string;
  cadenceRule: string;
  pairedSince: string;
  nextSlotDate: string; // YYYY-MM-DD
  nextSlotStatus: 'due' | 'held' | 'rescheduled';
  midYearEprLogged: boolean;
  yearEndEprLogged: boolean;
  yearEndSummaryNotes: string;
  meetings: HrbpMeeting[];
}

export type QuickActionModalType =
  | null
  | 'log_meeting'
  | 'log_review'
  | 'flag_idle'
  | 'flag_absence'
  | 'nominate_promotion'
  | 'open_pip'
  | 'recurring_1on1'
  | 'log_hrbp_meeting'
  | 'hrbp_summary'
  | 'hrbp_schedule'
  | 'visualize';
