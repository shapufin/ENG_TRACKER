import { cn } from '@/src/lib/utils';
import type { BreakdownItem, TicketPriority, TicketStatus } from '@/src/types/performance';

interface TicketBreakdownSectionProps {
  totalScoped: number;
  statusFilter: 'all' | TicketStatus;
  statusItems: BreakdownItem[];
  priorityItems: BreakdownItem[];
  categoryItems: BreakdownItem[];
  activeTicketStatus: 'all' | TicketStatus;
  activeTicketPriority: 'all' | TicketPriority;
  activeTicketCategory: string;
  onStatusFilterChange: (status: 'all' | TicketStatus) => void;
  onDrillStatus: (status: TicketStatus) => void;
  onDrillPriority: (priority: TicketPriority) => void;
  onDrillCategory: (category: string) => void;
}

function getStatusBarColor(key: string) {
  switch (key) {
    case 'closed':
      return 'bg-emerald-600';
    case 'open':
      return 'bg-blue-600';
    case 'cancelled':
      return 'bg-slate-400';
    default:
      return 'bg-amber-500';
  }
}

function getPriorityBarColor(key: string) {
  switch (key) {
    case 'critical':
      return 'bg-red-600';
    case 'high':
      return 'bg-amber-500';
    case 'medium':
      return 'bg-blue-600';
    default:
      return 'bg-slate-400';
  }
}

export function TicketBreakdownSection({
  totalScoped,
  statusFilter,
  statusItems,
  priorityItems,
  categoryItems,
  activeTicketStatus,
  activeTicketPriority,
  activeTicketCategory,
  onStatusFilterChange,
  onDrillStatus,
  onDrillPriority,
  onDrillCategory,
}: TicketBreakdownSectionProps) {
  return (
    <section
      aria-label="Ticket distribution breakdown"
      className="overflow-hidden rounded-xl border border-slate-200 bg-white"
    >
      {/* Unified Header with Clean Segmented Status Scope */}
      <div className="flex flex-col gap-2.5 border-b border-slate-200/80 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Where the tickets went</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Distribution by status, priority, and category · click any bar to filter Ticket Records
          </p>
        </div>

        <div
          role="group"
          aria-label="Scope breakdown by ticket status"
          className="inline-flex flex-wrap items-center rounded-lg border border-slate-200/90 bg-slate-100/80 p-0.5 text-xs"
        >
          {(
            [
              { id: 'all' as const, label: 'All' },
              { id: 'open' as const, label: 'Open' },
              { id: 'closed' as const, label: 'Closed' },
              { id: 'cancelled' as const, label: 'Cancelled' },
              { id: 'other' as const, label: 'Other' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onStatusFilterChange(opt.id)}
              className={cn(
                'h-7 rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer',
                statusFilter === opt.id
                  ? 'bg-white text-slate-900 shadow-2xs ring-1 ring-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* 3-Column Flat Hairline-Divided Breakdown Grid */}
      <div className="grid grid-cols-1 divide-y divide-slate-200/80 md:grid-cols-3 md:divide-x md:divide-y-0">
        {/* Col 1: Status */}
        <div className="p-4 sm:p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-800">Status</h3>
            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
              {totalScoped} total
            </span>
          </div>

          {statusItems.length === 0 ? (
            <p className="mt-4 text-xs text-slate-400">No tickets match this filter.</p>
          ) : (
            <div className="mt-3 space-y-2.5">
              {statusItems.map((item) => {
                const isSelected = activeTicketStatus === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => onDrillStatus(item.key as TicketStatus)}
                    className={cn(
                      'block w-full rounded-md p-1.5 -mx-1.5 text-left transition-colors cursor-pointer',
                      isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    )}
                  >
                    <div className="flex items-center justify-between text-xs tabular-nums">
                      <span
                        className={cn(
                          'font-medium',
                          isSelected ? 'text-blue-700' : 'text-slate-700'
                        )}
                      >
                        {item.label}
                      </span>
                      <span className="font-mono text-slate-900 font-semibold">
                        {item.count}{' '}
                        <span className="font-normal text-slate-400">
                          ({Math.round(item.pct)}%)
                        </span>
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={cn(
                          'h-full origin-left rounded-full transition-transform duration-300',
                          getStatusBarColor(item.key)
                        )}
                        style={{ transform: `scaleX(${Math.max(0.03, item.pct / 100)})` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Col 2: Priority */}
        <div className="p-4 sm:p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-800">Priority</h3>
            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
              {priorityItems.length} tiers
            </span>
          </div>

          {priorityItems.length === 0 ? (
            <p className="mt-4 text-xs text-slate-400">No tickets match this filter.</p>
          ) : (
            <div className="mt-3 space-y-2.5">
              {priorityItems.map((item) => {
                const isSelected = activeTicketPriority === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => onDrillPriority(item.key as TicketPriority)}
                    className={cn(
                      'block w-full rounded-md p-1.5 -mx-1.5 text-left transition-colors cursor-pointer',
                      isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    )}
                  >
                    <div className="flex items-center justify-between text-xs tabular-nums">
                      <span
                        className={cn(
                          'font-medium',
                          isSelected ? 'text-blue-700' : 'text-slate-700'
                        )}
                      >
                        {item.label}
                      </span>
                      <span className="font-mono text-slate-900 font-semibold">
                        {item.count}{' '}
                        <span className="font-normal text-slate-400">
                          ({Math.round(item.pct)}%)
                        </span>
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={cn(
                          'h-full origin-left rounded-full transition-transform duration-300',
                          getPriorityBarColor(item.key)
                        )}
                        style={{ transform: `scaleX(${Math.max(0.03, item.pct / 100)})` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Col 3: Category */}
        <div className="p-4 sm:p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-800">Category</h3>
            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
              {categoryItems.length} groups
            </span>
          </div>

          {categoryItems.length === 0 ? (
            <p className="mt-4 text-xs text-slate-400">No tickets match this filter.</p>
          ) : (
            <div className="mt-3 space-y-2.5">
              {categoryItems.slice(0, 5).map((item) => {
                const isSelected = activeTicketCategory === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => onDrillCategory(item.key)}
                    className={cn(
                      'block w-full rounded-md p-1.5 -mx-1.5 text-left transition-colors cursor-pointer',
                      isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                      <span
                        className={cn(
                          'truncate font-medium',
                          isSelected ? 'text-blue-700' : 'text-slate-700'
                        )}
                      >
                        {item.label}
                      </span>
                      <span className="font-mono text-slate-900 font-semibold shrink-0">
                        {item.count}{' '}
                        <span className="font-normal text-slate-400">
                          ({Math.round(item.pct)}%)
                        </span>
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full origin-left rounded-full bg-slate-700 transition-transform duration-300"
                        style={{ transform: `scaleX(${Math.max(0.03, item.pct / 100)})` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
