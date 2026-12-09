import { useEffect, useState } from 'react';
import { FileSpreadsheet, Upload } from 'lucide-react';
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
import { MONTH_OPTIONS_2026 } from '@/src/lib/performanceUtils';
import type { PerformanceMember } from '@/src/types/performance';

interface ImportTicketsModalProps {
  open: boolean;
  members: PerformanceMember[];
  defaultMemberId?: string | null;
  defaultMonthKey: string;
  onClose: () => void;
  onImport: (memberId: string, monthKey: string, batchSize: number, customFileName?: string) => void;
}

export function ImportTicketsModal({
  open,
  members,
  defaultMemberId,
  defaultMonthKey,
  onClose,
  onImport,
}: ImportTicketsModalProps) {
  const [memberId, setMemberId] = useState<string>(defaultMemberId || members[0]?.id || '');
  const [monthKey, setMonthKey] = useState<string>(defaultMonthKey);
  const [batchSize, setBatchSize] = useState<number>(8);
  const [fileName, setFileName] = useState<string>('');

  useEffect(() => {
    if (!open) return;
    setMemberId(defaultMemberId || members[0]?.id || '');
    setMonthKey(defaultMonthKey);
    setBatchSize(8);
    setFileName('');
  }, [open, defaultMemberId, defaultMonthKey, members]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!memberId || !monthKey) return;
    onImport(memberId, monthKey, batchSize, fileName.trim() || undefined);
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Import ticket CSV</DialogTitle>
          <DialogDescription>
            Attach a monthly ServiceNow export to auto-discover ticket columns and update SLA,
            resolution percentiles, and trend charts.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">Team member</label>
              <Select value={memberId} onValueChange={setMemberId}>
                <SelectTrigger className="w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {members.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.name} ({m.team})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">
                Reporting month
              </label>
              <Select value={monthKey} onValueChange={setMonthKey}>
                <SelectTrigger className="w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MONTH_OPTIONS_2026.map((m) => (
                    <SelectItem key={m.key} value={m.key}>
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">
              Upload CSV file (or load sample ServiceNow batch)
            </label>
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50/70 px-4 py-5 text-center transition-colors hover:border-blue-400 hover:bg-blue-50/30">
              <FileSpreadsheet className="h-6 w-6 text-slate-400" />
              <span className="mt-2 text-xs font-medium text-slate-700">
                {fileName || 'Click to choose a .csv export, or submit directly for a sample batch'}
              </span>
              <span className="mt-0.5 text-[11px] text-slate-400">
                Auto-maps Ticket ID, Status, Priority, Category, Created, Resolved &amp; SLA
              </span>
              <input
                type="file"
                accept=".csv,.xlsx"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) setFileName(file.name);
                }}
              />
            </label>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-xs">
            <span className="text-slate-600">Sample batch size</span>
            <div className="inline-flex items-center gap-1">
              {[6, 12, 20].map((size) => (
                <button
                  key={size}
                  type="button"
                  onClick={() => setBatchSize(size)}
                  className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium cursor-pointer transition-colors ${
                    batchSize === size
                      ? 'border-blue-300 bg-blue-50 text-blue-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {size} rows
                </button>
              ))}
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" className="gap-1.5">
              <Upload className="h-3.5 w-3.5" />
              <span>Import {batchSize} tickets</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
