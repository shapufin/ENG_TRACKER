import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TABLE_HEAD_CELL_CLASS, TABLE_HEAD_ROW_CLASS } from "@/components/ui/tableStyles";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AlertTriangle, Eye, Wrench } from "lucide-react";
import { FieldMappingGrid } from "./FieldMappingGrid";
import { OUR_FIELDS } from "../constants/fields";
import { previewCellForColumn, previewColumns } from "./previewTable";
import type { UploadPreview } from "../types/ticketKPI";

interface UploadPreviewPanelProps {
  preview: UploadPreview;
  onImport: (override: boolean) => void;
  isImporting: boolean;
  /** Real column headers read from the uploaded file, offered as mapping
   *  autocomplete suggestions. */
  detectedColumns?: string[];
  /** The mapping currently in effect (profile mapping + any overrides
   *  already applied). Used to seed the "fix mapping" editor. */
  currentMapping: Record<string, string>;
  /** Re-runs preview against the same file with a new field mapping. */
  onRemap: (mapping: Record<string, string>) => void;
  /** Maps unrecognised status values to open, closed or cancelled and re-previews. */
  onMapStatuses: (draft: Record<string, string>) => void;
  isRemapping: boolean;
  /** Only the profile's creator or an admin may persist a mapping fix back
   *  onto the shared profile — everyone else can still fix their own import. */
  canSaveMapping: boolean;
  saveMappingOverrides: boolean;
  onSaveMappingOverridesChange: (value: boolean) => void;
}

const humanizeIssueLabel = (issueKey: string): string => {
  const field = issueKey.replace(/^missing_/, "");
  const def = OUR_FIELDS.find((f) => f.key === field);
  return def?.label ?? field;
};

export const UploadPreviewPanel: React.FC<UploadPreviewPanelProps> = ({
  preview,
  onImport,
  isImporting,
  detectedColumns,
  currentMapping,
  onRemap,
  onMapStatuses,
  isRemapping,
  canSaveMapping,
  saveMappingOverrides,
  onSaveMappingOverridesChange,
}) => {
  const [showMappingFix, setShowMappingFix] = useState(false);
  const [draftMapping, setDraftMapping] = useState(currentMapping);
  const [statusDraft, setStatusDraft] = useState<Record<string, string>>({});
  const unmapped = preview.unmapped_statuses ?? [];
  const issueEntries = Object.entries(preview.issues || {});

  const handleOpenMappingFix = () => {
    setDraftMapping(currentMapping);
    setShowMappingFix(true);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <Eye className="text-primary h-5 w-5" />
          Preview ({preview.total_records} records)
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {preview.import_mode === "multi" && (preview.months?.length ?? 0) > 0 && (
          <div className="border-border bg-muted/40 space-y-2 rounded-md border p-3 text-sm">
            <div className="font-medium">
              Multi-month export detected ({preview.months?.length} months)
            </div>
            <p className="text-muted-foreground text-xs">
              Rows are grouped by their opening date month. Months that already have an import
              will be skipped automatically.
            </p>
            <ul className="space-y-1 text-xs">
              {preview.months?.map((m) => (
                <li key={m.month} className="flex items-center justify-between gap-2">
                  <span className="font-medium tabular-nums">{m.month.slice(0, 7)}</span>
                  <div className="flex items-center gap-2">
                    <span className="text-muted-foreground">{m.row_count} tickets</span>
                    {m.status === "ready" ? (
                      <Badge
                        variant="outline"
                        className="border-tone-success-border bg-tone-success-surface text-tone-success-text"
                      >
                        Ready to import
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className="border-tone-warning-border bg-tone-warning-surface text-tone-warning-text"
                      >
                        {m.status === "reviewed"
                          ? "Reviewed (will skip)"
                          : "Already imported (will skip)"}
                      </Badge>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            {(preview.unassigned_row_count ?? 0) > 0 && (
              <p className="text-tone-warning-text text-xs">
                {preview.unassigned_row_count} row
                {preview.unassigned_row_count === 1 ? "" : "s"} have no usable opening date and
                will be skipped.
              </p>
            )}
          </div>
        )}

        {preview.import_mode !== "multi" && preview.has_existing_upload && (
          <div className="border-tone-warning-border bg-tone-warning-surface flex items-center gap-2 rounded-md border p-3 text-sm">
            <AlertTriangle className="text-tone-warning-text h-4 w-4" />
            <span>
              {preview.existing_record_count} tickets are already imported for this month. Replacing
              them needs a Manager, Line Manager or administrator, and an import that was already
              reviewed can only be replaced by an administrator.
            </span>
          </div>
        )}

        {issueEntries.length > 0 && (
          <div className="border-tone-warning-border bg-tone-warning-surface space-y-2 rounded-md border p-3 text-sm">
            <div className="flex items-center gap-2 font-medium">
              <AlertTriangle className="text-tone-warning-text h-4 w-4" />
              Some fields look unmapped or empty
            </div>
            <ul className="ml-6 list-disc space-y-0.5 text-xs">
              {issueEntries.map(([key, count]) => (
                <li key={key}>
                  {count} row{count === 1 ? "" : "s"} missing {humanizeIssueLabel(key)}
                </li>
              ))}
            </ul>
            <Button variant="outline" size="sm" onClick={handleOpenMappingFix}>
              <Wrench className="mr-2 h-4 w-4" />
              Fix column mapping
            </Button>
          </div>
        )}

        {unmapped.length > 0 && (
          <div className="border-tone-warning-border bg-tone-warning-surface space-y-3 rounded-md border p-3 text-sm">
            <div className="flex items-center gap-2 font-medium">
              <AlertTriangle className="text-tone-warning-text h-4 w-4" />
              Some statuses are not recognised and count as Other
            </div>
            <ul className="space-y-2">
              {unmapped.map(({ value, count }) => (
                <li key={value} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs">
                    {value} ({count} ticket{count === 1 ? "" : "s"})
                  </span>
                  <Select
                    value={statusDraft[value] ?? ""}
                    onValueChange={(group) => setStatusDraft((d) => ({ ...d, [value]: group }))}
                  >
                    <SelectTrigger className="w-[160px]" aria-label={`Map status ${value}`}>
                      <SelectValue placeholder="Keep as Other" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="open">Open</SelectItem>
                      <SelectItem value="closed">Closed</SelectItem>
                      <SelectItem value="cancelled">Cancelled</SelectItem>
                    </SelectContent>
                  </Select>
                </li>
              ))}
            </ul>
            <Button
              variant="outline"
              size="sm"
              disabled={isRemapping || Object.keys(statusDraft).length === 0}
              onClick={() => {
                onMapStatuses(statusDraft);
                setStatusDraft({});
              }}
            >
              Apply status mapping
            </Button>
          </div>
        )}

        {!issueEntries.length && (
          <Button variant="ghost" size="sm" onClick={handleOpenMappingFix} className="text-xs">
            <Wrench className="mr-2 h-4 w-4" />
            Fix column mapping
          </Button>
        )}

        {showMappingFix && (
          <div className="space-y-3 rounded-md border p-3">
            <p className="text-muted-foreground text-xs">
              Map our fields to the actual column names detected in your file, then re-preview.
            </p>
            <FieldMappingGrid
              fields={OUR_FIELDS}
              mapping={draftMapping}
              onChange={setDraftMapping}
              detectedColumns={detectedColumns}
            />
            {canSaveMapping && (
              <div className="flex items-center gap-2">
                <Checkbox
                  id="save-mapping-overrides"
                  checked={saveMappingOverrides}
                  onCheckedChange={(checked) => onSaveMappingOverridesChange(checked === true)}
                />
                <Label htmlFor="save-mapping-overrides" className="text-xs font-normal">
                  Save this mapping to the profile for future imports
                </Label>
              </div>
            )}
            <div className="flex gap-2">
              <Button size="sm" disabled={isRemapping} onClick={() => onRemap(draftMapping)}>
                {isRemapping ? "Re-checking..." : "Re-preview with this mapping"}
              </Button>
              <Button size="sm" variant="outline" onClick={() => setShowMappingFix(false)}>
                Cancel
              </Button>
            </div>
          </div>
        )}

        {preview.errors.length > 0 && (
          <div className="space-y-1">
            {preview.errors.map((err, i) => (
              <div
                key={i}
                className="bg-muted text-destructive flex items-center gap-2 rounded-md p-2 text-sm"
              >
                <AlertTriangle className="h-4 w-4" />
                {err}
              </div>
            ))}
          </div>
        )}

        {preview.preview_rows && preview.preview_rows.length > 0 && (
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <thead>
                <tr className={TABLE_HEAD_ROW_CLASS}>
                  {previewColumns(preview.preview_rows[0]).map((k) => (
                    <th key={k} className={cn(TABLE_HEAD_CELL_CLASS, "px-3 py-2")}>
                      {k}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {preview.preview_rows.map((row, i) => (
                  <tr key={i}>
                    {previewColumns(preview.preview_rows[0]).map((k, j) => (
                      <td key={j} className="px-3 py-2">
                        {previewCellForColumn(k, (row as Record<string, unknown>)[k])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {Object.entries(preview.status_breakdown).map(([status, count]) => (
            <Badge key={status} variant="outline">
              {status}: {count}
            </Badge>
          ))}
          {Object.entries(preview.priority_breakdown).map(([priority, count]) => (
            <Badge key={priority} variant="secondary">
              {priority}: {count}
            </Badge>
          ))}
          {Object.entries(preview.category_breakdown).map(([category, count]) => (
            <Badge key={category}>
              {category}: {count}
            </Badge>
          ))}
        </div>

        <div className="flex gap-2">
          {preview.import_mode === "multi" ? (
            <Button
              onClick={() => onImport(false)}
              disabled={
                isImporting ||
                preview.errors.length > 0 ||
                !(preview.months ?? []).some((m) => m.status === "ready")
              }
              className="flex-1"
            >
              {isImporting ? "Importing..." : "Import Ready Months"}
            </Button>
          ) : (
            <>
              <Button
                onClick={() => onImport(false)}
                disabled={isImporting || preview.errors.length > 0}
                className="flex-1"
              >
                {isImporting ? "Importing..." : "Import"}
              </Button>
              <Button
                variant="outline"
                onClick={() => onImport(true)}
                disabled={isImporting || !preview.has_existing_upload}
                className="flex-1"
              >
                Override
              </Button>
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
};
