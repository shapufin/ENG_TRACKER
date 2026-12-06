import React, { useMemo, useState } from "react";
import { FormDialog } from "@/components/ui/FormDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ModalSection } from "@/components/ui/ModalSection";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DatePicker } from "@/components/ui/DatePicker";
import { TimeHoursGrid } from "@/components/ui/TimeHoursGrid";
import { UserSelectField } from "@/components/common/forms/UserSelectField";
import { useFormFieldUpdater } from "@/components/common/forms/useFormFieldUpdater";
import { HoursLogDurationControls } from "@/pages/hours_logs/components/HoursLogDurationControls";
import { findOverlappingHoursLog } from "@/pages/hours_logs/components/hoursLogTimeUtils";
import { usePlugins } from "@/context/PluginContext";
import { usePluginPermissions } from "@/hooks/usePluginPermissions";
import { getPluginComponent } from "@/plugins";
import type { OvertimeLog } from "@/types";

interface OvertimeFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: boolean;
  editingLog?: OvertimeLog | null;
  isAdmin: boolean;
  form: {
    user: string;
    client: string;
    date: string;
    start_time: string;
    end_time: string;
    hours: string;
    description: string;
    evidence_type: "ticket" | "email" | "call" | "other";
    evidence: string;
    ticket_references: string[];
  };
  formErrors: { client?: string; date?: string; start_time?: string; end_time?: string };
  users?: { id: number; full_name?: string; username?: string }[];
  clients?: { id: number; name: string }[];
  previewHours: number | null;
  previewNote?: string;
  isSubmitting: boolean;
  onSubmit: (e: React.FormEvent) => void;
  onSaveAndAddAnother?: () => void;
  loadedLogs?: OvertimeLog[];
  currentUserId?: number;
  onFormChange: (form: {
    user: string;
    client: string;
    date: string;
    start_time: string;
    end_time: string;
    hours: string;
    description: string;
    evidence_type: "ticket" | "email" | "call" | "other";
    evidence: string;
    ticket_references: string[];
  }) => void;
  onFormErrorsChange: (errors: {
    client?: string;
    date?: string;
    start_time?: string;
    end_time?: string;
  }) => void;
}

// fallow-ignore-next-line complexity
export const OvertimeFormDialog: React.FC<OvertimeFormDialogProps> = ({
  open,
  onOpenChange,
  editing,
  isAdmin,
  form,
  formErrors,
  users,
  clients,
  previewHours,
  previewNote,
  isSubmitting,
  onSubmit,
  onSaveAndAddAnother,
  loadedLogs = [],
  currentUserId,
  onFormChange,
  onFormErrorsChange,
  editingLog,
}) => {
  const updateField = useFormFieldUpdater(form, formErrors, onFormChange, onFormErrorsChange);
  const [ticketDraft, setTicketDraft] = useState("");
  const addTicketReference = () => {
    const value = ticketDraft.trim();
    if (!value || form.ticket_references.length >= 20) return;
    const normalizeReference = (ref: string) =>
      ref
        .trim()
        .toLowerCase()
        .replace(/^(inc|ticket|t|#)\s*-?\s*/, "")
        .replace(/\s+/g, "");
    const normalized = normalizeReference(value);
    if (form.ticket_references.some((ref) => normalizeReference(ref) === normalized)) {
      setTicketDraft("");
      return;
    }
    updateField("ticket_references", [...form.ticket_references, value]);
    setTicketDraft("");
  };
  const { activePlugins } = usePlugins();
  const { canManage } = usePluginPermissions();
  const TicketLinkSection = getPluginComponent(
    "ticket_kpi",
    "TicketLinkSection"
  ) as React.ComponentType<{ overtimeLogId: number }> | null;
  const showTicketLinks =
    editing &&
    !!editingLog?.id &&
    activePlugins.some((plugin) => plugin.name === "ticket_kpi") &&
    canManage("ticket_kpi") &&
    !!TicketLinkSection;

  // Pickers only offer active clients, so a record that already points at an
  // archived (or no-longer-assigned) client would render an empty field and
  // could not be saved unchanged. Inject that one client back (G8).
  const clientOptions = useMemo(() => {
    const options = [...(clients ?? [])];
    const recordClient = editingLog?.client;
    if (editing && recordClient && !options.some((client) => client.id === recordClient)) {
      options.push({
        id: recordClient,
        name: editingLog?.client_name ?? `Client ${recordClient}`,
      });
    }
    return options;
  }, [clients, editing, editingLog]);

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
      title={editing ? "Edit Overtime" : "New Overtime"}
      description="Record the overtime hours and supporting details."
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
      <ModalSection title="Shift & client" columns={2}>
        {!editing && isAdmin && (
          <UserSelectField
            value={form.user}
            users={users}
            onChange={(value) => updateField("user", value)}
          />
        )}
        <div className="space-y-2">
          <Label>Client</Label>
          <Select value={form.client} onValueChange={(v) => updateField("client", v)}>
            <SelectTrigger className={formErrors.client ? "border-destructive" : undefined}>
              <SelectValue placeholder="Select client" />
            </SelectTrigger>
            <SelectContent>
              {clientOptions.map((c) => (
                <SelectItem key={c.id} value={String(c.id)}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {formErrors.client && <p className="text-destructive text-xs">{formErrors.client}</p>}
        </div>
        <div className="space-y-2">
          <Label>Date (DD/MM/YYYY)</Label>
          <DatePicker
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
        previewNote={previewNote}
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
      />
      <div className="border-border/70 bg-muted/30 flex items-center justify-between rounded-lg border px-3 py-2 text-xs">
        <span className="text-muted-foreground font-medium">Payroll period</span>
        <span className="text-foreground font-medium">{payrollLabel}</span>
      </div>
      <ModalSection title="Evidence & notes" columns={1}>
        <div className="space-y-2">
          <Label>Evidence type</Label>
          <Select
            value={form.evidence_type}
            onValueChange={(v) =>
              updateField("evidence_type", v as "ticket" | "email" | "call" | "other")
            }
          >
            <SelectTrigger>
              <SelectValue placeholder="Select evidence type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ticket">Ticket</SelectItem>
              <SelectItem value="email">Email</SelectItem>
              <SelectItem value="call">Call</SelectItem>
              <SelectItem value="other">Other</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {form.evidence_type === "ticket" && (
          <div className="space-y-2">
            <Label>Ticket references</Label>
            <div className="flex gap-2">
              <Input
                value={ticketDraft}
                onChange={(event) => setTicketDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    addTicketReference();
                  }
                }}
                placeholder="Add ticket ID"
                aria-label="Add structured ticket reference"
              />
              <Button type="button" variant="outline" onClick={addTicketReference}>
                Add
              </Button>
            </div>
            {form.ticket_references.length > 0 && (
              <div className="flex flex-wrap gap-2" aria-label="Structured ticket references">
                {form.ticket_references.map((reference, index) => (
                  <Button
                    key={`${reference}-${index}`}
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      updateField(
                        "ticket_references",
                        form.ticket_references.filter((_, i) => i !== index)
                      )
                    }
                  >
                    {reference} ×
                  </Button>
                ))}
              </div>
            )}
            <p className="text-muted-foreground text-xs">
              Up to 20 references. Click a reference to remove it.
            </p>
          </div>
        )}
        {form.evidence_type !== "ticket" && (
          <div className="space-y-2">
            <Label>Reference / Evidence</Label>
            <Input
              value={form.evidence}
              onChange={(e) => updateField("evidence", e.target.value)}
              placeholder="Email reference, call log, etc."
            />
          </div>
        )}
        {showTicketLinks && TicketLinkSection && editingLog?.id && (
          <TicketLinkSection overtimeLogId={editingLog.id} />
        )}
        <div className="space-y-2">
          <Label>Description</Label>
          <Input
            value={form.description}
            onChange={(e) => updateField("description", e.target.value)}
          />
        </div>
      </ModalSection>
    </FormDialog>
  );
};
