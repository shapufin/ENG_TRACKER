import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AllLeaveRequestsView } from '@/src/components/leave-requests/AllLeaveRequestsView';
import { EmployeesLeaveTable } from '@/src/components/leave-requests/EmployeesLeaveTable';
import { EmployeeVacationsModal } from '@/src/components/leave-requests/EmployeeVacationsModal';
import { LeaveKpiStrip } from '@/src/components/leave-requests/LeaveKpiStrip';
import { LeavePageHeader } from '@/src/components/leave-requests/LeavePageHeader';
import { LeaveWorkspaceToolbar } from '@/src/components/leave-requests/LeaveWorkspaceToolbar';
import { LogLeaveDialog } from '@/src/components/leave-requests/LogLeaveDialog';
import { useLeaveRequests } from '@/src/hooks/useLeaveRequests';

export function LeaveRequestsPage() {
  const {
    employees,
    records,
    filters,
    kpis,
    filteredRecords,
    employeeSummaries,
    monthlySections,
    inspectedEmployeeId,
    inspectedEmployeeSummary,
    inspectedEmployeeIndex,
    selectedRecordIds,
    hasActiveFilters,
    updateFilter,
    setViewMode,
    toggleSort,
    resetFilters,
    setInspectedEmployeeId,
    stepInspectedEmployee,
    toggleRecordSelection,
    toggleGroupSelection,
    clearSelection,
    mutateLeaveStatus,
    addLeaveRequest,
    findTeamOverlaps,
    exportCsv,
  } = useLeaveRequests();

  const [logModalOpen, setLogModalOpen] = useState(false);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <main className="mx-auto max-w-[1360px] space-y-5 px-4 py-6 sm:px-6 lg:px-8 lg:py-7">
        {/* 1. Executive Header */}
        <LeavePageHeader
          pendingCount={kpis.pending}
          isPendingActive={filters.status === 'pending'}
          onTogglePending={() =>
            updateFilter('status', filters.status === 'pending' ? 'all' : 'pending')
          }
          onExport={(scope) => exportCsv(scope)}
          onOpenLogModal={() => setLogModalOpen(true)}
        />

        {/* 2. Balanced 4-Column Flat KPI Strip (Eliminates Orphan 7th Card) */}
        <LeaveKpiStrip
          total={kpis.total}
          pending={kpis.pending}
          approved={kpis.approved}
          rejected={kpis.rejected}
          vacation={kpis.vacation}
          sick={kpis.sick}
          recovery={kpis.recovery}
          exhaustedCount={kpis.exhaustedCount}
          lowBalanceCount={kpis.lowBalanceCount}
          activeStatus={filters.status}
          activeType={filters.type}
          lowBalanceOnly={filters.lowBalanceOnly}
          onSelectStatus={(status) => {
            updateFilter('status', status);
            if (status === 'all') {
              updateFilter('type', 'all');
              updateFilter('lowBalanceOnly', false);
            }
          }}
          onSelectType={(type) => updateFilter('type', type)}
          onToggleLowBalance={() => updateFilter('lowBalanceOnly', !filters.lowBalanceOnly)}
        />

        {/* 3. Unified Single-Elevation Workspace Card */}
        <section
          aria-label="Leave requests workspace"
          className="overflow-hidden rounded-xl border border-slate-200 bg-white"
        >
          <LeaveWorkspaceToolbar
            filters={filters}
            totalRecordCount={records.length}
            employeeCount={employeeSummaries.length}
            filteredRecordCount={filteredRecords.length}
            statusCounts={{
              total: kpis.total,
              pending: kpis.pending,
              approved: kpis.approved,
              rejected: kpis.rejected,
            }}
            typeCounts={{
              vacation: kpis.vacation,
              sick: kpis.sick,
              recovery: kpis.recovery,
            }}
            hasActiveFilters={hasActiveFilters}
            onViewModeChange={setViewMode}
            onSearchChange={(val) => updateFilter('search', val)}
            onStatusChange={(status) => updateFilter('status', status)}
            onTypeChange={(type) => updateFilter('type', type)}
            onManagerChange={(val) => updateFilter('manager', val)}
            onLineManagerChange={(val) => updateFilter('lineManager', val)}
            onDateRangeChange={(start, end) => {
              updateFilter('startDate', start);
              updateFilter('endDate', end);
            }}
            onResetFilters={resetFilters}
          />

          <AnimatePresence mode="wait" initial={false}>
            {filters.viewMode === 'by-employee' ? (
              <motion.div
                key="by-employee"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              >
                <EmployeesLeaveTable
                  summaries={employeeSummaries}
                  sortKey={filters.sortKey}
                  sortDirection={filters.sortDirection}
                  inspectedEmployeeId={inspectedEmployeeId}
                  hasActiveFilters={hasActiveFilters}
                  onToggleSort={toggleSort}
                  onInspectEmployee={setInspectedEmployeeId}
                  onResetFilters={resetFilters}
                />
              </motion.div>
            ) : (
              <motion.div
                key="all-requests"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              >
                <AllLeaveRequestsView
                  sections={monthlySections}
                  selectedIds={selectedRecordIds}
                  hasActiveFilters={hasActiveFilters}
                  findTeamOverlaps={findTeamOverlaps}
                  onToggleRecord={toggleRecordSelection}
                  onToggleGroup={toggleGroupSelection}
                  onClearSelection={clearSelection}
                  onInspectEmployee={setInspectedEmployeeId}
                  onApprove={(ids) => mutateLeaveStatus(ids, 'approved')}
                  onReject={(ids, reason) => mutateLeaveStatus(ids, 'rejected', reason)}
                  onRevertPending={(ids) => mutateLeaveStatus(ids, 'pending')}
                  onResetFilters={resetFilters}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </section>
      </main>

      {/* 4. Employee Vacations Review Modal */}
      <EmployeeVacationsModal
        summary={inspectedEmployeeSummary}
        currentIndex={inspectedEmployeeIndex}
        totalEmployees={employeeSummaries.length}
        findTeamOverlaps={findTeamOverlaps}
        onClose={() => setInspectedEmployeeId(null)}
        onStepEmployee={stepInspectedEmployee}
        onApprove={(ids) => mutateLeaveStatus(ids, 'approved')}
        onReject={(ids, reason) => mutateLeaveStatus(ids, 'rejected', reason)}
        onRevertPending={(ids) => mutateLeaveStatus(ids, 'pending')}
        onExportEmployee={(empId) => exportCsv('employee', empId)}
      />

      {/* 5. Log Leave Modal */}
      <LogLeaveDialog
        open={logModalOpen}
        employees={employees}
        records={records}
        onClose={() => setLogModalOpen(false)}
        onSubmit={addLeaveRequest}
      />
    </div>
  );
}
