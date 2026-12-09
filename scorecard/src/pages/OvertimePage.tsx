import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { OvertimeDetailDialog } from '@/src/components/overtime/OvertimeDetailDialog';
import { OvertimeEntryModal } from '@/src/components/overtime/OvertimeEntryModal';
import { OvertimeHeader } from '@/src/components/overtime/OvertimeHeader';
import { OvertimeKpiStrip } from '@/src/components/overtime/OvertimeKpiStrip';
import { OvertimeTable } from '@/src/components/overtime/OvertimeTable';
import { OvertimeWorkspaceToolbar } from '@/src/components/overtime/OvertimeWorkspaceToolbar';
import { useOvertime } from '@/src/hooks/useOvertime';
import type { OvertimeEntry } from '@/src/types/overtime';

export function OvertimePage() {
  const {
    filteredEntries,
    dayGroups,
    filters,
    kpis,
    columns,
    visibleColumnCount,
    availableClients,
    selectedIds,
    inspectedEntry,
    hasActiveFilters,
    updateFilter,
    setViewMode,
    toggleSort,
    toggleColumn,
    resetFilters,
    toggleEntrySelection,
    toggleBatchSelection,
    clearSelection,
    setInspectedEntryId,
    findSameDayOverlaps,
    saveOvertimeEntry,
    mutateStatus,
    deleteEntries,
    exportData,
  } = useOvertime();

  const [entryModalOpen, setEntryModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<OvertimeEntry | null>(null);
  const [duplicateSource, setDuplicateSource] = useState<OvertimeEntry | null>(null);

  const openNewModal = () => {
    setEditingEntry(null);
    setDuplicateSource(null);
    setEntryModalOpen(true);
  };

  const openEditModal = (entry: OvertimeEntry) => {
    setDuplicateSource(null);
    setEditingEntry(entry);
    setEntryModalOpen(true);
  };

  const openDuplicateModal = (entry: OvertimeEntry) => {
    setEditingEntry(null);
    setDuplicateSource(entry);
    setEntryModalOpen(true);
  };

  const closeEntryModal = () => {
    setEntryModalOpen(false);
    setEditingEntry(null);
    setDuplicateSource(null);
  };

  const filteredTotalHours = filteredEntries.reduce((sum, e) => sum + e.hours, 0);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <main className="mx-auto max-w-[1360px] space-y-5 px-4 py-6 sm:px-6 lg:px-8 lg:py-7">
        {/* 1. Executive Header with Consolidated Period & Export Controls */}
        <OvertimeHeader
          startDate={filters.startDate}
          endDate={filters.endDate}
          entryCount={kpis.totalEntries}
          onDateRangeChange={(start, end) => {
            updateFilter('startDate', start);
            updateFilter('endDate', end);
          }}
          onExport={(format, scope) => exportData(format, scope)}
          onOpenAddModal={openNewModal}
        />

        {/* 2. Balanced 4-Column Flat KPI Strip */}
        <OvertimeKpiStrip
          totalHours={kpis.totalHours}
          totalEntries={kpis.totalEntries}
          approvedHours={kpis.approvedHours}
          approvedCount={kpis.approvedCount}
          pendingHours={kpis.pendingHours}
          pendingCount={kpis.pendingCount}
          rejectedHours={kpis.rejectedHours}
          rejectedCount={kpis.rejectedCount}
          nightOrWeekendCount={kpis.nightOrWeekendCount}
          clientBreakdown={kpis.clientBreakdown}
          activeStatus={filters.status}
          activeClient={filters.client}
          onSelectStatus={(status) => updateFilter('status', status)}
          onSelectClient={(client) => updateFilter('client', client)}
        />

        {/* 3. Unified Single-Elevation Overtime Workspace Card */}
        <section
          aria-label="Overtime entries workspace"
          className="overflow-hidden rounded-xl border border-slate-200 bg-white"
        >
          <OvertimeWorkspaceToolbar
            filters={filters}
            dayGroupCount={dayGroups.length}
            filteredEntryCount={filteredEntries.length}
            filteredTotalHours={filteredTotalHours}
            statusCounts={{
              total: kpis.totalEntries,
              pending: kpis.pendingCount,
              approved: kpis.approvedCount,
              rejected: kpis.rejectedCount,
            }}
            availableClients={availableClients}
            columns={columns}
            visibleColumnCount={visibleColumnCount}
            hasActiveFilters={hasActiveFilters}
            onViewModeChange={setViewMode}
            onSearchChange={(val) => updateFilter('search', val)}
            onStatusChange={(status) => updateFilter('status', status)}
            onClientChange={(client) => updateFilter('client', client)}
            onPayrollChange={(payroll) => updateFilter('payroll', payroll)}
            onToggleColumn={toggleColumn}
            onResetFilters={resetFilters}
          />

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={filters.viewMode}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              <OvertimeTable
                viewMode={filters.viewMode}
                entries={filteredEntries}
                dayGroups={dayGroups}
                columns={columns}
                sortKey={filters.sortKey}
                sortDirection={filters.sortDirection}
                selectedIds={selectedIds}
                hasActiveFilters={hasActiveFilters}
                onToggleSort={toggleSort}
                onToggleEntry={toggleEntrySelection}
                onToggleBatch={toggleBatchSelection}
                onClearSelection={clearSelection}
                onInspectEntry={setInspectedEntryId}
                onEditEntry={openEditModal}
                onDuplicateEntry={openDuplicateModal}
                onApprove={(ids) => mutateStatus(ids, 'approved')}
                onReject={(ids) => mutateStatus(ids, 'rejected')}
                onRevertPending={(ids) => mutateStatus(ids, 'pending')}
                onDelete={deleteEntries}
                onExportSelected={() => exportData('csv', 'selected')}
                onResetFilters={resetFilters}
                onOpenAddModal={openNewModal}
              />
            </motion.div>
          </AnimatePresence>
        </section>
      </main>

      {/* 4. New / Edit / Duplicate Overtime Modal */}
      <OvertimeEntryModal
        open={entryModalOpen}
        editingEntry={editingEntry}
        duplicateSource={duplicateSource}
        findSameDayOverlaps={findSameDayOverlaps}
        onClose={closeEntryModal}
        onSubmit={saveOvertimeEntry}
      />

      {/* 5. Overtime Detail & Review Modal */}
      <OvertimeDetailDialog
        entry={inspectedEntry}
        onClose={() => setInspectedEntryId(null)}
        onEdit={openEditModal}
        onDuplicate={openDuplicateModal}
        onApprove={(ids) => mutateStatus(ids, 'approved')}
        onReject={(ids, reason) => mutateStatus(ids, 'rejected', reason)}
        onRevertPending={(ids) => mutateStatus(ids, 'pending')}
        onDelete={deleteEntries}
      />
    </div>
  );
}
