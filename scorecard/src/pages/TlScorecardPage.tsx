import { useCallback, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ScorecardActionModals } from '@/src/components/tl-scorecard/ScorecardActionModals';
import { ScorecardOverviewTab } from '@/src/components/tl-scorecard/ScorecardOverviewTab';
import { ScorecardPartnershipTab } from '@/src/components/tl-scorecard/ScorecardPartnershipTab';
import { ScorecardRecordsTab } from '@/src/components/tl-scorecard/ScorecardRecordsTab';
import { ScorecardTeamTab } from '@/src/components/tl-scorecard/ScorecardTeamTab';
import { ScorecardVisualizeModal } from '@/src/components/tl-scorecard/ScorecardVisualizeModal';
import { TlScorecardHeader } from '@/src/components/tl-scorecard/TlScorecardHeader';
import { useTlScorecard } from '@/src/hooks/useTlScorecard';
import type {
  HrbpMeeting,
  QuickActionModalType,
  RecordCategory,
} from '@/src/types/tlScorecard';

export function TlScorecardPage() {
  const scorecard = useTlScorecard();
  const [activeModal, setActiveModal] = useState<QuickActionModalType>(null);
  const [preselectedMemberId, setPreselectedMemberId] = useState<string | null>(null);
  const [editingHrbpMeeting, setEditingHrbpMeeting] = useState<HrbpMeeting | null>(null);

  const openModal = useCallback((modal: QuickActionModalType, memberId?: string) => {
    setPreselectedMemberId(memberId ?? null);
    setEditingHrbpMeeting(null);
    setActiveModal(modal);
  }, []);

  const openEditHrbpMeeting = useCallback((meeting: HrbpMeeting) => {
    setPreselectedMemberId(null);
    setEditingHrbpMeeting(meeting);
    setActiveModal('log_hrbp_meeting');
  }, []);

  const closeModal = useCallback(() => {
    setActiveModal(null);
    setPreselectedMemberId(null);
    setEditingHrbpMeeting(null);
  }, []);

  const jumpToCategory = useCallback(
    (category: RecordCategory) => {
      scorecard.setActiveCategory(category);
      scorecard.setRecordsMemberFilter('all');
      scorecard.setRecordsStateFilter('all');
      scorecard.setActiveTab('records');
    },
    [scorecard]
  );

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      {/* Full-Bleed Crisp White Executive Header Shell */}
      <TlScorecardHeader
        activeTab={scorecard.activeTab}
        selectedMonth={scorecard.selectedMonth}
        selectedYear={scorecard.selectedYear}
        teamSize={scorecard.metrics.teamSize}
        totalRecords={scorecard.metrics.totalAllRecords}
        hrbpMeetingCount={scorecard.partnership.meetings.length}
        onTabChange={scorecard.setActiveTab}
        onMonthChange={scorecard.setSelectedMonth}
        onYearChange={scorecard.setSelectedYear}
        onExportCsv={scorecard.exportSummaryCsv}
        onOpenVisualize={() => openModal('visualize')}
      />

      {/* Cool Slate Workspace Canvas with Compact Executive Rhythm */}
      <main className="mx-auto max-w-[1360px] px-4 py-5 sm:px-6 lg:px-8">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={scorecard.activeTab}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
          >
            {scorecard.activeTab === 'overview' && (
              <ScorecardOverviewTab
                members={scorecard.members}
                records={scorecard.records}
                metrics={scorecard.metrics}
                onSwitchTab={scorecard.setActiveTab}
                onJumpToCategory={jumpToCategory}
                onOpenModal={openModal}
                onCompleteEprStep={scorecard.completeEprStep}
                onToggleRecordComplete={scorecard.toggleRecordComplete}
              />
            )}

            {scorecard.activeTab === 'team' && (
              <ScorecardTeamTab
                members={scorecard.members}
                governanceByMember={scorecard.governanceByMember}
                recurringSchedule={scorecard.recurringSchedule}
                openPips={scorecard.metrics.activePips}
                openAbsences={scorecard.metrics.openAbsences}
                goalsDoneCount={scorecard.metrics.goalsDoneCount}
                finalReviewDoneCount={scorecard.metrics.finalReviewDoneCount}
                onUpdateSeniority={scorecard.updateMemberSeniority}
                onLogMeetingForMember={(memberId) => openModal('log_meeting', memberId)}
                onJumpToMemberRecords={(memberId) =>
                  scorecard.jumpToMemberRecords(memberId, 'meetings')
                }
                onOpenModal={openModal}
              />
            )}

            {scorecard.activeTab === 'records' && (
              <ScorecardRecordsTab
                activeCategory={scorecard.activeCategory}
                onCategoryChange={scorecard.setActiveCategory}
                categoryCounts={scorecard.metrics.categoryCounts}
                resolvedRatePct={scorecard.metrics.resolvedRatePct}
                filteredRecords={scorecard.filteredRecords}
                members={scorecard.members}
                search={scorecard.recordsSearch}
                onSearchChange={scorecard.setRecordsSearch}
                stateFilter={scorecard.recordsStateFilter}
                onStateFilterChange={scorecard.setRecordsStateFilter}
                memberFilter={scorecard.recordsMemberFilter}
                onMemberFilterChange={scorecard.setRecordsMemberFilter}
                dateFilter={scorecard.recordsDateFilter}
                onDateFilterChange={scorecard.setRecordsDateFilter}
                onToggleRecordComplete={scorecard.toggleRecordComplete}
                onExportCsv={() => scorecard.exportSummaryCsv('records')}
                onOpenModal={openModal}
              />
            )}

            {scorecard.activeTab === 'partnership' && (
              <ScorecardPartnershipTab
                partnership={scorecard.partnership}
                onMarkSlotHeld={() => scorecard.markHrbpSlotHeld()}
                onOpenModal={openModal}
                onEditMeeting={openEditHrbpMeeting}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Unified Quick-Action & Edit Dialog */}
      <ScorecardActionModals
        activeModal={activeModal}
        preselectedMemberId={preselectedMemberId}
        editingHrbpMeeting={editingHrbpMeeting}
        members={scorecard.members}
        partnership={scorecard.partnership}
        recurringSchedule={scorecard.recurringSchedule}
        onClose={closeModal}
        onAddRecord={scorecard.addRecord}
        onSaveRecurringSchedule={scorecard.setRecurringSchedule}
        onSaveHrbpMeeting={scorecard.saveHrbpMeeting}
        onSaveYearEndSummary={scorecard.saveYearEndHrbpSummary}
        onRescheduleHrbp={scorecard.rescheduleHrbpSlot}
      />

      {/* 12-Month Analytics Visualize Modal */}
      <ScorecardVisualizeModal
        open={activeModal === 'visualize'}
        year={scorecard.selectedYear}
        currentEngagement={scorecard.metrics.engagementScore}
        currentOneOnOnePct={scorecard.metrics.oneOnOneCompliancePct}
        managerSyncsYtd={scorecard.metrics.managerSyncsYtd}
        onClose={closeModal}
      />
    </div>
  );
}
