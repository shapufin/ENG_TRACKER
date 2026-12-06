import React, { useMemo } from "react";
import { FormDialog } from "@/components/ui/FormDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ModalSection } from "@/components/ui/ModalSection";
import { DatePicker } from "@/components/ui/DatePicker";
import { TimeHoursGrid } from "@/components/ui/TimeHoursGrid";
import { UserSelectField } from "@/components/common/forms/UserSelectField";
import { useFormFieldUpdater } from "@/components/common/forms/useFormFieldUpdater";
import { HoursLogDurationControls } from "@/pages/hours_logs/components/HoursLogDurationControls";
import { findOverlappingHoursLog } from "@/pages/hours_logs/components/hoursLogTimeUtils";
import { Checkbox } from "@/components/ui/checkbox";
import type { StandbyLog } from "@/types";

interface StandbyFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: boolean;
  editingLog?: StandbyLog | null;
  isAdmin: boolean;
  form: {
    user: string;
    date: string;
    start_time: string;
    end_time: string;
    hours: string;
    description: string;
    client_ids: number[];
  };
  formErrors: { date?: string; start_time?: string; end_time?: string };
  users?: { id: number; full_name?: string; username?: string }[];
  clients?: { id: number; name: string }[];
  previewHours: number | null;
  isSubmitting: boolean;
  onSubmit: (e: React.FormEvent) => void;
  onSaveAndAddAnother?: () => void;
  loadedLogs?: StandbyLog[];
  currentUserId?: number;
  onFormChange: (form: {
    user: string;
    date: string;
    start_time: string;
    end_time: string;
    hours: string;
    description: string;
    client_ids: number[];
  }) => void;
  onFormErrorsChange: (errors: { date?: string; start_time?: string; end_time?: string }) => void;
}

export const StandbyFormDialog: React.FC<StandbyFormDialogProps> = ({
  open,
  onOpenChange,
  editing,
  editingLog,
  isAdmin,
  form,
  formErrors,
  users,
  clients,
  previewHours,
  isSubmitting,
  onSubmit,
  onSaveAndAddAnother,
  loadedLogs = [],
  currentUserId,
  onFormChange,
  onFormErrorsChange,
}) => {
  const updateField = useFormFieldUpdater(form, formErrors, onFormChange, onFormErrorsChange);

  // Pickers only offer active clients, so the clients an existing standby
  // covers would disappear from this list (and become impossible to see or
  // untick). Inject them from the record itself (G8).
  const clientOptions = useMemo(() => {
    const options = [...(clients ?? [])];
    if (editing && editingLog) {
      (editingLog.client_ids ?? []).forEach((id, index) => {
        if (!options.some((client) => client.id === id)) {
          options.push({ id, name: editingLog.client_names?.[index] ?? `Client ${id}` });
        }
      });
    }
    return options;
  }, [clients, editing, editingLog]);

  const toggleClient = (clientId: number) => {
    const current = form.client_ids || [];
    const next = current.includes(clientId)
      ? current.filter((id) => id !== clientId)
      : [...current, clientId];
    onFormChange({ ...form, client_ids: next });
  };

  const overlap = useMemo(
    () =>
      findOverlappingHoursLog(loadedLogs, {
        date: form.date,
        startTime: form.start_time,
        endTime: form.end_time,
        editingId: editingLog?.id ?? null,
        userId: isAdmin && form.user ? Number(form.user) : (editingLog?.user ?? currentUserId),
      }),
    [
      loadedLogs,
      form.date,
      form.start_time,
      form.end_time,
      editingLog,
      isAdmin,
      form.user,
      currentUserId,
    ]
  );

  const overlapWarning = overlap
    ? `Overlaps with loaded entry (${overlap.start_time?.slice(0, 5) ?? "--"}–${overlap.end_time?.slice(0, 5) ?? "--"}). Overlap check covers loaded entries only.`
    : null;

  const payrollLabel =
    editing && editingLog
      ? (editingLog.requested_period_label ??
        (editingLog.is_carried_over ? "Next month" : "Same month"))
      : "Assigned when submitted";

  return (
    <FormDialog
      mobileSheet
      open={open}
      onOpenChange={onOpenChange}
      title={editing ? "Edit Standby" : "New Standby"}
      description="Record standby coverage and its schedule."
      onSubmit={onSubmit}
      isSubmitting={isSubmitting}
      extraFooterActions={
        !editing && onSaveAndAddAnother ? (
          <Button
            type="submit"
            variant="outline"
            disabled={isSubmitting}
            onClick={onSaveAndAddAnother}
          >
            Save &amp; add another
          </Button>
        ) : undefined
      }
    >
      <ModalSection title="Schedule" columns={2}>
        {!editing && isAdmin && (
          <UserSelectField
            value={form.user}
            users={users}
            onChange={(value) => updateField("user", value)}
          />
        )}
        <div className="space-y-2">
          <Label htmlFor="standby-date">Date (DD/MM/YYYY)</Label>
          <DatePicker
            id="standby-date"
            value={form.date}
            onChange={(v) => updateField("date", v)}
            placeholder="DD/MM/YYYY"
          />
          {formErrors.date && <p className="text-destructive text-xs">{formErrors.date}</p>}
        </div>
      </ModalSection>
      <TimeHoursGrid
        startTime={form.start_time}
        endTime={form.end_time}
        hours={form.hours}
        previewHours={previewHours}
        startTimeError={formErrors.start_time}
        endTimeError={formErrors.end_time}
        onStartTimeChange={(v) => updateField("start_time", v)}
        onEndTimeChange={(v) => updateField("end_time", v)}
      />
      <HoursLogDurationControls
        startTime={form.start_time}
        endTime={form.end_time}
        onEndTimeChange={(v) => updateField("end_time", v)}
        overlapWarning={overlapWarning}
        crossMidnightNote={
          !editing
            ? "Cross-midnight standby splits into two calendar-day records when saved."
            : undefined
        }
      />
      <div className="border-border/70 bg-muted/30 flex items-center justify-between rounded-lg border px-3 py-2 text-xs">
        <span className="text-muted-foreground font-medium">Payroll period</span>
        <span className="text-foreground font-medium">{payrollLabel}</span>
      </div>
      <ModalSection title="Coverage & notes" columns={1}>
        <div className="space-y-2">
          <Label>Clients (optional — select all clients covered by this standby)</Label>
          <div className="no-scrollbar max-h-32 space-y-2 overflow-y-auto rounded-xl border p-2.5">
            {clientOptions.length ? (
              clientOptions.map((c) => (
                <div key={c.id} className="flex items-center gap-2">
                  <Checkbox
                    id={`standby-client-${c.id}`}
                    checked={form.client_ids?.includes(c.id) ?? false}
                    onCheckedChange={() => toggleClient(c.id)}
                  />
                  <Label htmlFor={`standby-client-${c.id}`} className="text-sm">
                    {c.name}
                  </Label>
                </div>
              ))
            ) : (
              <p className="text-muted-foreground text-xs">No clients available.</p>
            )}
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="standby-description">Description</Label>
          <Input
            id="standby-description"
            value={form.description}
            onChange={(e) => updateField("description", e.target.value)}
          />
        </div>
      </ModalSection>
    </FormDialog>
  );
};
