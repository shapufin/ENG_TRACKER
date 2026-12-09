import { CheckCircle2, Clock, Copy, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { copyText } from '@/src/lib/copyText';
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
  formatResolutionHours,
  getTicketPriorityLabel,
  getTicketStatusLabel,
} from '@/src/lib/performanceUtils';
import type { TicketRecord } from '@/src/types/performance';

interface TicketDetailDialogProps {
  ticket: TicketRecord | null;
  onClose: () => void;
}

export function TicketDetailDialog({ ticket, onClose }: TicketDetailDialogProps) {
  if (!ticket) return null;

  const copyId = () => {
    void copyText(ticket.ticketId).then((ok) =>
      ok ? toast.success(`Copied ${ticket.ticketId}`) : toast.error('Could not copy to clipboard')
    );
  };

  return (
    <Dialog open={Boolean(ticket)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <DialogTitle className="font-mono">{ticket.ticketId}</DialogTitle>
            <button
              type="button"
              onClick={copyId}
              aria-label="Copy ticket ID"
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
          </div>
          <DialogDescription>{ticket.title}</DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200/80 bg-slate-50/60 p-3.5 text-xs">
          <div>
            <div className="text-[11px] text-slate-500">Status &amp; priority</div>
            <div className="mt-0.5 font-semibold text-slate-900">
              {getTicketStatusLabel(ticket.status)} · {getTicketPriorityLabel(ticket.priority)}
            </div>
          </div>

          <div>
            <div className="text-[11px] text-slate-500">SLA outcome</div>
            <div className="mt-0.5">
              {ticket.sla === 'met' ? (
                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Met (target {ticket.slaTargetHours}h)</span>
                </span>
              ) : ticket.sla === 'breached' ? (
                <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                  <XCircle className="h-3.5 w-3.5" />
                  <span>Breached (target {ticket.slaTargetHours}h)</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 font-medium text-slate-600">
                  <Clock className="h-3.5 w-3.5" />
                  <span>In progress (target {ticket.slaTargetHours}h)</span>
                </span>
              )}
            </div>
          </div>

          <div>
            <div className="text-[11px] text-slate-500">Category</div>
            <div className="mt-0.5 font-medium text-slate-800">{ticket.category}</div>
          </div>

          <div>
            <div className="text-[11px] text-slate-500">Actual resolution</div>
            <div className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
              {formatResolutionHours(ticket.resolutionHours)}
            </div>
          </div>

          <div>
            <div className="text-[11px] text-slate-500">Assignee</div>
            <div className="mt-0.5 font-medium text-slate-800">{ticket.assignee}</div>
          </div>

          <div>
            <div className="text-[11px] text-slate-500">Requester</div>
            <div className="mt-0.5 font-medium text-slate-800">{ticket.requester}</div>
          </div>

          <div>
            <div className="text-[11px] text-slate-500">Created</div>
            <div className="mt-0.5 font-mono text-slate-700 tabular-nums">{ticket.createdAt}</div>
          </div>

          <div>
            <div className="text-[11px] text-slate-500">Resolved</div>
            <div className="mt-0.5 font-mono text-slate-700 tabular-nums">
              {ticket.resolvedAt ?? 'Open'}
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
