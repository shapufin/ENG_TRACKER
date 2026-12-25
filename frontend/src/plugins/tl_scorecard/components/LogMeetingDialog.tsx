import React, { useEffect, useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldLabel } from "@/components/ui/FieldLabel";
import { FormDialog } from "@/components/ui/FormDialog";
import { InfoCallout } from "@/components/ui/InfoCallout";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/useAuth";
import { currentBusinessDateISO } from "@/lib/date-format-utils";
import { userService } from "@/services/userService";
import type { Meeting, MeetingKind } from "../types/tlScorecard";
import { tlScorecardService } from "../services/tlScorecardService";
import { OptionSelect, type SelectOption } from "./MemberSelectField";

type MeetingType = MeetingKind;

interface LogMeetingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (data: {
    meeting_type: MeetingType;
    counterparty: number | null;
    team: number | null;
    occurred_on: string;
    notes: string;
    reference_url?: string;
    onboarding_discussed?: boolean;
    pm_note?: string;
  }) => Promise<void>;
  /** In edit mode type, counterparty and team are fixed; `onCreate` receives the edited values. */
  mode?: "create" | "edit";
  initial?: Meeting;
  /** Create mode: the person and date of a planned slot. */
  prefill?: { counterparty?: number; occurredOn?: string };
  /** Create mode for who holds live meetings: 1-on-1s and squad meetings have their own page. */
  managerOnly?: boolean;
}

const todayIso = () => currentBusinessDateISO();

export const LogMeetingDialog: React.FC<LogMeetingDialogProps> = ({
  open,
  onOpenChange,
  onCreate,
  mode = "create",
  initial,
  prefill,
  managerOnly = false,
}) => {
  const isEdit = mode === "edit";
  const { user } = useAuth();
  const [meetingType, setMeetingType] = useState<MeetingType>(
    initial?.meeting_type ?? (managerOnly ? "tl_sync" : "one_on_one")
  );
  const [counterpartyId, setCounterpartyId] = useState<number | null>(
    initial?.counterparty ?? prefill?.counterparty ?? null
  );
  const [teamId, setTeamId] = useState<number | null>(
    initial?.team ?? user?.teams?.[0]?.id ?? null
  );
  const [options, setOptions] = useState<SelectOption[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [occurredOn, setOccurredOn] = useState(
    initial?.occurred_on ?? prefill?.occurredOn ?? todayIso()
  );
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [referenceUrl, setReferenceUrl] = useState(initial?.reference_url ?? "");
  const [onboardingDiscussed, setOnboardingDiscussed] = useState<boolean>(
    initial?.onboarding_discussed ?? false
  );
  const [pmNote, setPmNote] = useState(initial?.pm_note ?? "");
  const [pmName, setPmName] = useState<string | null>(null);
  const [pmLoaded, setPmLoaded] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const needsCounterparty = meetingType === "one_on_one" || meetingType === "tl_sync";
  const needsTeam = meetingType === "team_meeting";
  const teams = user?.teams ?? [];

  // A staff member editing someone else's meeting never sees or sends pm_note.
  const isOtherOrganizer =
    isEdit && initial != null && (user?.id == null || initial.organizer !== user.id);

  // The PM note only exists when a Project Manager is paired with this Line Manager.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    Promise.resolve()
      .then(() => tlScorecardService.getMyProjectManager())
      .then((result) => {
        if (!cancelled) setPmName(result?.name?.trim() || null);
      })
      .catch(() => {
        if (!cancelled) setPmName(null);
      })
      .finally(() => {
        if (!cancelled) setPmLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const showPmNote = !isOtherOrganizer && Boolean(pmName);
  const readOnlyPmNote = pmLoaded && !showPmNote && isEdit && Boolean(initial?.pm_note?.trim());

  // A one-on-one is with someone on your team; a Manager meeting is with a Manager.
  useEffect(() => {
    if (!open || isEdit || !needsCounterparty) return;
    let cancelled = false;
    const load: Promise<SelectOption[]> =
      meetingType === "one_on_one"
        ? userService
            .getMyTeamMembers({ excludeLeaders: true })
            .then((profiles) =>
              profiles.map((p) => ({ id: p.user.id, label: p.user.full_name || p.user.username }))
            )
        : userService
            .getItalianTeamLeaders()
            .then((leaders) =>
              leaders.map((l) => ({ id: l.id, label: l.full_name || l.username }))
            );
    load
      .then((loaded) => {
        if (!cancelled) {
          setOptions(loaded);
          setLoadError(null);
        }
      })
      .catch(() => {
        if (!cancelled)
          setLoadError("Could not load the list of people. Close this dialog and try again.");
      });
    return () => {
      cancelled = true;
    };
  }, [open, isEdit, needsCounterparty, meetingType]);

  const canSubmit =
    occurredOn &&
    (!needsCounterparty || counterpartyId !== null) &&
    (!needsTeam || teamId !== null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setIsSubmitting(true);
    try {
      await onCreate({
        meeting_type: meetingType,
        counterparty: needsCounterparty ? counterpartyId : null,
        team: needsTeam ? teamId : null,
        occurred_on: occurredOn,
        notes,
        reference_url: referenceUrl.trim(),
        onboarding_discussed: meetingType === "one_on_one" ? onboardingDiscussed : false,
        ...(showPmNote ? { pm_note: pmNote } : {}),
      });
      if (!isEdit) {
        setNotes("");
        setCounterpartyId(null);
        setReferenceUrl("");
        setOnboardingDiscussed(false);
        setPmNote("");
      }
      onOpenChange(false);
    } catch {
      // The caller reports the failure; keep the dialog open for a retry.
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? "Edit meeting" : managerOnly ? "Log a Manager meeting" : "Log a meeting"}
      description={
        managerOnly
          ? "Private notes stay visible only to you and staff."
          : "Logs a 1-on-1 (individual meeting), Manager meeting or squad meeting — private notes stay visible only to you and staff."
      }
      onSubmit={handleSubmit}
      isSubmitting={isSubmitting}
      submitLabel={isEdit ? "Save changes" : "Log meeting"}
      submitDisabled={!canSubmit}
      size="md"
    >
      <div className="space-y-4">
        {isEdit ? (
          <InfoCallout
            tone="neutral"
            label={
              <span className="text-muted-foreground">
                With:{" "}
                <span className="text-foreground font-medium">
                  {initial?.counterparty_name ?? "Whole team"}
                </span>
              </span>
            }
          />
        ) : (
          <>
            {!managerOnly && (
              <div className="space-y-2">
                <FieldLabel htmlFor="meeting-type" required>
                  Type
                </FieldLabel>
                <Select
                  value={meetingType}
                  onValueChange={(v) => {
                    const nextType = v as MeetingType;
                    setMeetingType(nextType);
                    setCounterpartyId(null);
                    setOptions([]);
                    if (nextType !== "one_on_one") {
                      setOnboardingDiscussed(false);
                    }
                  }}
                >
                  <SelectTrigger id="meeting-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="one_on_one">1-on-1 (Individual meeting)</SelectItem>
                    <SelectItem value="tl_sync">Manager meeting</SelectItem>
                    <SelectItem value="team_meeting">Squad meeting</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

            {needsCounterparty && (
              <div className="space-y-2">
                <FieldLabel htmlFor="meeting-counterparty" required>
                  {meetingType === "one_on_one" ? "Team member" : "Manager"}
                </FieldLabel>
                <OptionSelect
                  id="meeting-counterparty"
                  value={counterpartyId}
                  options={options}
                  placeholder={
                    meetingType === "one_on_one" ? "Select a team member..." : "Select a Manager..."
                  }
                  onChange={setCounterpartyId}
                />
                {loadError && (
                  <p role="alert" className="text-tone-danger-text mt-1 text-xs">
                    {loadError}
                  </p>
                )}
              </div>
            )}

            {needsTeam && teams.length > 1 && (
              <div className="space-y-2">
                <FieldLabel htmlFor="meeting-team" required>
                  Team
                </FieldLabel>
                <OptionSelect
                  id="meeting-team"
                  value={teamId}
                  options={teams.map((t) => ({ id: t.id, label: t.name }))}
                  placeholder="Select a team..."
                  onChange={setTeamId}
                />
              </div>
            )}
            {needsTeam && teams.length === 0 && (
              <p role="alert" className="text-tone-danger-text text-xs">
                You are not assigned to a team, so a squad meeting cannot be logged.
              </p>
            )}
          </>
        )}

        {meetingType === "one_on_one" && (
          <div className="space-y-1.5">
            <div className="flex items-center space-x-2">
              <Checkbox
                id="meeting-onboarding"
                checked={onboardingDiscussed}
                onCheckedChange={(checked) => setOnboardingDiscussed(checked === true)}
              />
              <Label htmlFor="meeting-onboarding" className="cursor-pointer font-medium">
                Onboarding conversation
              </Label>
            </div>
            <p className="text-muted-foreground pl-6 text-xs">
              Tick when this 1-on-1 covered a new joiner's onboarding (within 14 days of their start
              date).
            </p>
          </div>
        )}

        <div className="space-y-2">
          <FieldLabel htmlFor="meeting-date" required>
            Date
          </FieldLabel>
          <Input
            id="meeting-date"
            type="date"
            value={occurredOn}
            // An old future-dated row stays editable; the API refuses moving it later.
            max={initial && initial.occurred_on > todayIso() ? undefined : todayIso()}
            onChange={(e) => setOccurredOn(e.target.value)}
          />
        </div>

        <div className="space-y-2">
          <FieldLabel htmlFor="meeting-notes">Notes</FieldLabel>
          <Textarea
            id="meeting-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="What was discussed..."
            rows={3}
          />
        </div>

        {showPmNote && (
          <div className="space-y-2">
            <FieldLabel htmlFor="meeting-pm-note">Note for your Project Manager</FieldLabel>
            <Textarea
              id="meeting-pm-note"
              value={pmNote}
              onChange={(e) => setPmNote(e.target.value)}
              rows={2}
            />
            <p className="text-muted-foreground text-xs">
              {meetingType === "one_on_one"
                ? "Your Project Manager sees this only while you share this 1-on-1 with them."
                : `Shared with ${pmName} when you save. Nobody else sees it except administrators.`}
            </p>
          </div>
        )}

        {readOnlyPmNote && (
          <div className="space-y-2">
            <FieldLabel htmlFor="meeting-pm-note-readonly">
              Note for your Project Manager
            </FieldLabel>
            <Textarea
              id="meeting-pm-note-readonly"
              value={initial?.pm_note ?? ""}
              readOnly
              disabled
              rows={2}
            />
            <p className="text-muted-foreground text-xs">This note cannot be changed here.</p>
          </div>
        )}

        <div className="space-y-2">
          <FieldLabel htmlFor="meeting-reference">Reference link</FieldLabel>
          <Input
            id="meeting-reference"
            type="url"
            value={referenceUrl}
            onChange={(e) => setReferenceUrl(e.target.value)}
            placeholder="https://..."
          />
        </div>
      </div>
    </FormDialog>
  );
};
