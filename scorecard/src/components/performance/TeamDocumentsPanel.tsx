import { Download, FileSpreadsheet, FileText, Trash2, Upload } from 'lucide-react';
import { Button } from '@/src/components/ui/button';
import { getMonthLabel } from '@/src/lib/performanceUtils';
import type { PerformanceDocument, PerformanceMember } from '@/src/types/performance';

interface TeamDocumentsPanelProps {
  documents: PerformanceDocument[];
  members: PerformanceMember[];
  periodLabel: string;
  onDownload: (doc: PerformanceDocument) => void;
  onDelete: (docId: string) => void;
  onOpenImport: () => void;
}

export function TeamDocumentsPanel({
  documents,
  members,
  periodLabel,
  onDownload,
  onDelete,
  onOpenImport,
}: TeamDocumentsPanelProps) {
  const memberById = new Map(members.map((m) => [m.id, m]));

  return (
    <section
      aria-label="Performance documents"
      className="overflow-hidden rounded-xl border border-slate-200 bg-white"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 px-4 py-3.5 sm:px-5">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Team Documents &amp; Exports</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Uploaded ServiceNow CSV imports and monthly SLA reports · {periodLabel}
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onOpenImport}
          className="gap-1.5 text-xs"
        >
          <Upload className="h-3.5 w-3.5 text-slate-500" />
          <span>Upload CSV</span>
        </Button>
      </div>

      {documents.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-400">
            <FileText className="h-5 w-5" />
          </div>
          <h3 className="mt-3 text-sm font-semibold text-slate-900">No documents for this period</h3>
          <p className="mt-1 text-xs text-slate-500">
            Import a member CSV batch to attach ticket records and archive the source spreadsheet.
          </p>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={onOpenImport}
            className="mt-4 gap-1.5"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Import CSV</span>
          </Button>
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {documents.map((doc) => {
            const owner = doc.memberId ? memberById.get(doc.memberId) : null;
            return (
              <div
                key={doc.id}
                className="flex flex-col gap-2 px-4 py-3 transition-colors hover:bg-slate-50/80 sm:flex-row sm:items-center sm:justify-between sm:px-5"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-500">
                    {doc.fileType === 'pdf' ? (
                      <FileText className="h-4 w-4 text-slate-600" />
                    ) : (
                      <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate font-mono text-xs font-semibold text-slate-900">
                      {doc.fileName}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 tabular-nums">
                      <span>{owner ? owner.name : 'Team-wide report'}</span>
                      <span aria-hidden="true">·</span>
                      <span>{getMonthLabel(doc.monthKey)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{doc.rowCount} rows</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{doc.sizeLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span>Uploaded {doc.uploadedAt}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-1.5 shrink-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => onDownload(doc)}
                    className="h-7 gap-1 text-xs"
                  >
                    <Download className="h-3.5 w-3.5 text-slate-500" />
                    <span>Download</span>
                  </Button>
                  <button
                    type="button"
                    onClick={() => onDelete(doc.id)}
                    aria-label={`Remove ${doc.fileName}`}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
