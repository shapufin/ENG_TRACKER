import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ImportTicketsModal } from '@/src/components/performance/ImportTicketsModal';
import { MemberBreakdownTable } from '@/src/components/performance/MemberBreakdownTable';
import { MemberKpiStrip } from '@/src/components/performance/MemberKpiStrip';
import { MemberPerformanceHeader } from '@/src/components/performance/MemberPerformanceHeader';
import { PerformanceTrendChart } from '@/src/components/performance/PerformanceTrendChart';
import { TeamDocumentsPanel } from '@/src/components/performance/TeamDocumentsPanel';
import { TeamKpiStrip } from '@/src/components/performance/TeamKpiStrip';
import { TeamPerformanceHeader } from '@/src/components/performance/TeamPerformanceHeader';
import { TeamSlaStandingsCard } from '@/src/components/performance/TeamSlaStandingsCard';
import { TicketBreakdownSection } from '@/src/components/performance/TicketBreakdownSection';
import { TicketDetailDialog } from '@/src/components/performance/TicketDetailDialog';
import { TicketRecordsWorkspace } from '@/src/components/performance/TicketRecordsWorkspace';
import { usePerformance } from '@/src/hooks/usePerformance';
import { getMonthLabel } from '@/src/lib/performanceUtils';
import type { TicketRecord } from '@/src/types/performance';

export function PerformanceWorkspace() {
  const {
    members,
    activeMember,
    activeMemberIndex,
    openMemberPerformance,
    backToTeam,
    stepActiveMember,

    teamTab,
    setTeamTab,
    selectedMonth,
    setSelectedMonth,
    teamKpis,
    teamTrendSeries,
    allMemberMetrics,
    filteredMemberMetrics,
    memberSearch,
    setMemberSearch,
    memberScopeFilter,
    setMemberScopeFilter,
    memberSortKey,
    memberSortDirection,
    toggleMemberSort,
    teamDocuments,

    memberPeriodMode,
    setMemberPeriodMode,
    memberKpis,
    member12MonthTrend,
    breakdownStatusFilter,
    setBreakdownStatusFilter,
    memberBreakdowns,
    ticketFilters,
    ticketFilterOptions,
    filteredMemberTickets,
    paginatedMemberTickets,
    ticketPage,
    setTicketPage,
    ticketPageSize,
    setTicketPageSize,
    totalTicketPages,
    ticketSortKey,
    ticketSortDirection,
    toggleTicketSort,
    updateTicketFilter,
    resetTicketFilters,
    hasActiveTicketFilters,
    memberDocuments,

    importTicketsForMember,
    deleteDocument,
    handleExportTeamCsv,
    handleDownloadYearPack,
    handleExportMemberTickets,
    handleDownloadDocument,
  } = usePerformance();

  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importTargetMemberId, setImportTargetMemberId] = useState<string | null>(null);
  const [inspectedTicket, setInspectedTicket] = useState<TicketRecord | null>(null);

  const openImportModal = (memberId?: string | null) => {
    setImportTargetMemberId(memberId ?? activeMember?.id ?? null);
    setImportModalOpen(true);
  };

  const teamPeriodLabel = teamTab === 'yearly' ? 'Full year 2026' : getMonthLabel(selectedMonth);
  const memberPeriodLabel =
    memberPeriodMode === 'yearly' ? 'Full year 2026' : getMonthLabel(selectedMonth);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <main className="mx-auto max-w-[1360px] px-4 py-6 sm:px-6 lg:px-8 lg:py-7">
        <AnimatePresence mode="wait" initial={false}>
          {!activeMember ? (
            /* ==================== VIEW 1: TEAM PERFORMANCE ==================== */
            <motion.div
              key="team-performance"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="space-y-5"
            >
              <TeamPerformanceHeader
                activeTab={teamTab}
                selectedMonth={selectedMonth}
                documentCount={teamDocuments.length}
                onTabChange={setTeamTab}
                onMonthChange={setSelectedMonth}
                onExportCsv={handleExportTeamCsv}
                onOpenImportModal={() => openImportModal(null)}
              />

              {teamTab === 'documents' ? (
                <TeamDocumentsPanel
                  documents={teamDocuments}
                  members={members}
                  periodLabel={getMonthLabel(selectedMonth)}
                  onDownload={handleDownloadDocument}
                  onDelete={deleteDocument}
                  onOpenImport={() => openImportModal(null)}
                />
              ) : (
                <>
                  <TeamKpiStrip
                    totalTickets={teamKpis.total}
                    closedTickets={teamKpis.closedTickets}
                    ticketDeltaPct={teamKpis.ticketDeltaPct}
                    membersWithData={teamKpis.membersWithData}
                    totalMembers={teamKpis.totalMembers}
                    avgResolutionHours={teamKpis.avgResolutionHours}
                    medianP50Hours={teamKpis.medianP50Hours}
                    p90Hours={teamKpis.p90Hours}
                    slaPct={teamKpis.slaPct}
                    slaMetCount={teamKpis.slaMetCount}
                    slaBreachedCount={teamKpis.slaBreachedCount}
                    periodLabel={teamPeriodLabel}
                    onFocusWithData={() =>
                      setMemberScopeFilter((prev) => (prev === 'with-data' ? 'all' : 'with-data'))
                    }
                    onFocusWatchSla={() =>
                      setMemberScopeFilter((prev) => (prev === 'watch' ? 'all' : 'watch'))
                    }
                  />

                  {/* Balanced Equal-Height 12-Col Analytics Row */}
                  <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
                    <PerformanceTrendChart
                      title={teamTab === 'yearly' ? '12-Month Team Trend' : '6-Month Team Trend'}
                      subtitle={
                        teamTab === 'yearly'
                          ? 'Full-year ticket volume vs average resolution time'
                          : 'Rolling 6-month ticket volume and average resolution hours'
                      }
                      series={teamTrendSeries}
                      activeMonthKey={teamTab === 'monthly' ? selectedMonth : undefined}
                      onSelectMonth={(monthKey) => {
                        setSelectedMonth(monthKey);
                        if (teamTab === 'yearly') setTeamTab('monthly');
                      }}
                      className="lg:col-span-8"
                    />

                    <div className="lg:col-span-4 flex flex-col">
                      <TeamSlaStandingsCard
                        metrics={allMemberMetrics}
                        onSelectMember={openMemberPerformance}
                      />
                    </div>
                  </div>

                  <MemberBreakdownTable
                    rows={filteredMemberMetrics}
                    totalMemberCount={members.length}
                    withDataCount={teamKpis.membersWithData}
                    search={memberSearch}
                    scopeFilter={memberScopeFilter}
                    sortKey={memberSortKey}
                    sortDirection={memberSortDirection}
                    onSearchChange={setMemberSearch}
                    onScopeFilterChange={setMemberScopeFilter}
                    onToggleSort={toggleMemberSort}
                    onOpenMember={openMemberPerformance}
                    onQuickImportMember={(memberId) => openImportModal(memberId)}
                  />
                </>
              )}
            </motion.div>
          ) : (
            /* ==================== VIEW 2: INDIVIDUAL MEMBER PERFORMANCE ==================== */
            <motion.div
              key={`member-${activeMember.id}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="space-y-5"
            >
              <MemberPerformanceHeader
                member={activeMember}
                allMembers={members}
                memberIndex={activeMemberIndex}
                periodMode={memberPeriodMode}
                selectedMonth={selectedMonth}
                onBackToTeam={backToTeam}
                onSelectMember={openMemberPerformance}
                onStepMember={stepActiveMember}
                onPeriodModeChange={setMemberPeriodMode}
                onMonthChange={setSelectedMonth}
                onDownloadYearPack={handleDownloadYearPack}
                onOpenImport={() => openImportModal(activeMember.id)}
              />

              <MemberKpiStrip
                totalTickets={memberKpis.total}
                closedTickets={memberKpis.closedTickets}
                openTickets={memberKpis.openTickets}
                avgResolutionHours={memberKpis.avgResolutionHours}
                teamAvgResolutionHours={memberKpis.teamAvgResolutionHours}
                medianP50Hours={memberKpis.medianP50Hours}
                p90Hours={memberKpis.p90Hours}
                slaPct={memberKpis.slaPct}
                slaMetCount={memberKpis.slaMetCount}
                slaBreachedCount={memberKpis.slaBreachedCount}
                periodLabel={memberPeriodLabel}
              />

              <PerformanceTrendChart
                title="12-Month Trend"
                subtitle={`${activeMember.name}'s monthly ticket throughput vs resolution speed and team average`}
                series={member12MonthTrend}
                activeMonthKey={memberPeriodMode === 'monthly' ? selectedMonth : undefined}
                showTeamBenchmark
                onSelectMonth={(monthKey) => {
                  setSelectedMonth(monthKey);
                  if (memberPeriodMode === 'yearly') setMemberPeriodMode('monthly');
                }}
              />

              <TicketBreakdownSection
                totalScoped={memberBreakdowns.totalScoped}
                statusFilter={breakdownStatusFilter}
                statusItems={memberBreakdowns.statusItems}
                priorityItems={memberBreakdowns.priorityItems}
                categoryItems={memberBreakdowns.categoryItems}
                activeTicketStatus={ticketFilters.status}
                activeTicketPriority={ticketFilters.priority}
                activeTicketCategory={ticketFilters.category}
                onStatusFilterChange={setBreakdownStatusFilter}
                onDrillStatus={(st) =>
                  updateTicketFilter('status', ticketFilters.status === st ? 'all' : st)
                }
                onDrillPriority={(pr) =>
                  updateTicketFilter('priority', ticketFilters.priority === pr ? 'all' : pr)
                }
                onDrillCategory={(cat) =>
                  updateTicketFilter('category', ticketFilters.category === cat ? 'all' : cat)
                }
              />

              <TicketRecordsWorkspace
                tickets={paginatedMemberTickets}
                totalFilteredCount={filteredMemberTickets.length}
                documents={memberDocuments}
                filters={ticketFilters}
                filterOptions={ticketFilterOptions}
                hasActiveFilters={hasActiveTicketFilters}
                page={ticketPage}
                pageSize={ticketPageSize}
                totalPages={totalTicketPages}
                sortKey={ticketSortKey}
                sortDirection={ticketSortDirection}
                onUpdateFilter={updateTicketFilter}
                onResetFilters={resetTicketFilters}
                onToggleSort={toggleTicketSort}
                onPageChange={setTicketPage}
                onPageSizeChange={setTicketPageSize}
                onInspectTicket={setInspectedTicket}
                onExportFilteredTickets={handleExportMemberTickets}
                onDownloadDocument={handleDownloadDocument}
                onDeleteDocument={deleteDocument}
                onOpenImport={() => openImportModal(activeMember.id)}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <ImportTicketsModal
        open={importModalOpen}
        members={members}
        defaultMemberId={importTargetMemberId}
        defaultMonthKey={selectedMonth}
        onClose={() => setImportModalOpen(false)}
        onImport={importTicketsForMember}
      />

      <TicketDetailDialog
        ticket={inspectedTicket}
        onClose={() => setInspectedTicket(null)}
      />
    </div>
  );
}
