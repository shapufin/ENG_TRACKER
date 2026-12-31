import React, { useId, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FileText,
  History,
  Lock,
  MoreHorizontal,
  Share2,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { MeetingMinutes } from "@/components/meetings/MeetingMinutes";
import { headerRows } from "@/components/meetings/minutesFacts";
import { useMinutesPdf } from "@/components/meetings/useMinutesPdf";
import { useMinutesWord } from "@/components/meetings/useMinutesWord";
import { UserAvatar } from "@/components/calendar/UserAvatar";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { touchTargetIcon, touchTarget } from "@/components/ui/controlSurface";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { IconWell } from "@/components/ui/IconWell";
import { InfoCallout } from "@/components/ui/InfoCallout";
import { toneTextClass } from "@/components/ui/tone";
import { useAuth } from "@/hooks/useAuth";
import { useIsBelowXl } from "@/hooks/useIsBelowXl";
import { useIsMobile } from "@/hooks/useIsMobile";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { cn } from "@/lib/utils";
import { refreshAfterMeeting, refreshScorecard } from "../../hooks/refreshScorecard";
import { useActionItems } from "../../hooks/useActionItems";
import { useDialogFocus } from "../../hooks/useDialogFocus";
import { useNow } from "../../hooks/useNow";
import { meetingReadersKey, useMeetingReaders } from "../../hooks/useMeetingReaders";
import {
  meetingFields,
  useMeetingAutosave,
  type MeetingFields,
} from "../../hooks/useMeetingAutosave";
import { meetingsService, staleRow } from "../../services/meetingsService";
import type { LiveMeeting, LiveMeetingType } from "../../types/meetings";
import type { MeetingReader } from "../../types/tlScorecard";
import { avatarSeed } from "../avatarSeed";
import { errorMessage } from "../records/errorMessage";
import { MeetingSharing } from "../records/MeetingSharing";
import { SCORECARD_CARD_CLASS } from "../scorecard/primitives";
import { ActionItems } from "./ActionItems";
import { goToCheck, unchecked } from "./taskCheck";
import { ConfidentialPanel, type ConfidentialHandle } from "./ConfidentialPanel";
import { ConflictNotice } from "./ConflictNotice";
import { copyMinutes } from "./copyMinutes";
import { DiscardDialog } from "./DiscardDialog";
import { ErrorText } from "./fields";
import { refusedText, MEETING_NOUN, deadlineOf, fieldLabel, meetingKey } from "./meetingMeta";
import { meetingType } from "./meetingTypes";
import { OneOnOneFields } from "./OneOnOneFields";
import { QuestionGuide } from "./QuestionGuide";
import { SaveStatus } from "./SaveStatus";
import { PmNote, TeamFields } from "./TeamFields";
import { useLeaveGuard } from "./useLeaveGuard";

type Autosave = ReturnType<typeof useMeetingAutosave<LiveMeeting, MeetingFields>>;

export interface FieldsProps extends Pick<Autosave, "value" | "change" | "leave" | "refused"> {
  meeting: LiveMeeting;
  /** For a click: nothing more is typed, so it is saved at once. */
  set: Autosave["change"];
  /** The year is closed: everything can be read and nothing changed. */
  readOnly: boolean;
}

/** The typed fields and sections of each type. */
const FIELDS: Record<LiveMeetingType, React.FC<FieldsProps>> = {
  one_on_one: OneOnOneFields,
  team_meeting: TeamFields,
};

const NOT_SAVED =
  "Something is not saved yet, so nothing was shared. Check the page and try again.";

/** The question before squad minutes are shared, naming only who is really there to read them. */
const squadShareText = (
  projectManager: MeetingReader | null | undefined,
  hasHbpr: boolean,
  byDeadline: boolean,
  released: boolean
) => {
  if (released)
    return "Share the released report with your squad? Your PM note is sent separately.";
  if (byDeadline)
    return "Share these minutes with your squad? Your paired Project Manager and assigned HBPR get the report at its deadline, and it locks then. Your PM note is sent separately.";
  if (projectManager === undefined)
    return "Your squad and any assigned HBPR or paired Project Manager can read these minutes. Your PM note is sent separately.";
  const others = [
    hasHbpr && "your assigned HBPR",
    projectManager && `your paired Project Manager, ${projectManager.name}`,
  ].filter(Boolean);
  const last = others.pop();
  const list = last ? `${["your squad", ...others].join(", ")} and ${last}` : "your squad";
  return `Share these minutes with ${list}?${projectManager ? " Your PM note is sent separately." : ""}`;
};

const Deadline: React.FC<{ meeting: LiveMeeting }> = ({ meeting }) => {
  const { tone, label } = deadlineOf(meeting, useNow());
  const Icon = { success: CheckCircle2, danger: AlertTriangle }[tone as string] ?? Clock;
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs", toneTextClass[tone])}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {label}
    </span>
  );
};

/** Plain facts of the header row; what is missing is left out. */
const Names: React.FC<{ meeting: LiveMeeting }> = ({ meeting }) => (
  <dl className="flex flex-wrap gap-x-8 gap-y-3 px-4 py-4 sm:px-6">
    {headerRows(meeting.header).map(({ label, value }) => (
      <div key={label} className="min-w-0">
        <dt className="text-muted-foreground text-xs">{label}</dt>
        <dd className="text-sm font-medium break-words">{value}</dd>
      </div>
    ))}
  </dl>
);

/**
 * One template meeting while it is held, for the Line Manager who holds it. Mount it with a `key`
 * per meeting: the autosave starts from the first row it gets.
 */
export const MeetingEditor: React.FC<{ meeting: LiveMeeting }> = ({ meeting }) => {
  const { user } = useAuth();
  const client = useQueryClient();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const isNarrow = useIsBelowXl();
  const key = meetingKey(meeting.id);
  const type = meetingType(meeting.meeting_type);
  const Fields = FIELDS[meeting.meeting_type];
  // A squad meeting without a team has no name in its header.
  const name =
    meeting.header[type.nameKey] ?? (type.nameKey === "team" ? "Squad" : "Former member");
  const readOnly = meeting.read_only !== null;

  const store = async (row: LiveMeeting) => {
    // A refresh under way may be older than this answer.
    await client.cancelQueries({ queryKey: key });
    // The items have their own writes, and one of them may be newer than this answer.
    client.setQueryData<LiveMeeting>(
      key,
      (old) => ({ ...row, action_items: old?.action_items ?? row.action_items }) as LiveMeeting
    );
    return row;
  };

  const autosave = useMeetingAutosave<LiveMeeting, MeetingFields>({
    row: meeting,
    fields: meetingFields,
    save: async (body) => store(await meetingsService.save(meeting.id, body)),
    storageKey: `meeting:${user?.id}:${meeting.id}`,
  });
  const { value, change, leave, refused } = autosave;
  const set: Autosave["change"] = (field, next) => {
    change(field, next);
    leave(field);
  };

  const items = useActionItems(meeting);
  const readers = useMeetingReaders(meeting.id);
  /** Null when nobody is paired, undefined while that is not known. */
  const projectManager = readers.data && readers.data.project_manager;
  const conflictNotice = useRef<HTMLElement>(null);
  const confidential = useRef<ConfidentialHandle>(null);
  const [privateUnsaved, setPrivateUnsaved] = useState(false);
  const [noteDraft, setNoteDraft] = useState<string | null>(null);
  const sentNote = value("pm_note");
  const noteUnsent = noteDraft !== null && noteDraft.trim() !== sentNote.trim();

  const guard = useLeaveGuard({
    unsaved:
      !["idle", "saved"].includes(autosave.status) || privateUnsaved || items.unsaved || noteUnsent,
    // The public text has its copy for a reload, until a sign-out; these three have none.
    save: async (signingOut) => {
      const saved = await Promise.all([
        items.flush(),
        confidential.current?.flush() ?? true,
        !signingOut || autosave.flush(),
      ]);
      return saved.every(Boolean) && !noteUnsent;
    },
  });

  const [dialog, setDialog] = useState<"share" | "discard" | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const focusAfterRef = useDialogFocus(dialog !== null);
  const share = useMutation({
    mutationFn: async () => {
      const saved = await Promise.all([items.flush(), autosave.flush()]);
      if (!saved.every(Boolean)) throw new Error(NOT_SAVED);
      const { revision } = client.getQueryData<LiveMeeting>(key)!;
      if (type.heldWith !== "squad") return meetingsService.share(meeting.id, revision);
      return meetingsService.share(meeting.id, revision, projectManager && projectManager.id);
    },
    onSuccess: async (row) => {
      await store(row);
      focusAfterRef.current = heading.current; // the share button is disabled now, or gone on a phone
      setDialog(null);
      toast.success(`Shared with ${type.readers(name)}`);
      refreshScorecard(client, "records", "scorecard");
    },
    onError: async (error) => {
      const current = staleRow<LiveMeeting>(error);
      if (current) await store(current);
    },
    // Also after a refusal: somebody else may be the Project Manager now.
    onSettled: () => client.invalidateQueries({ queryKey: meetingReadersKey(meeting.id) }),
    meta: { silentError: true }, // said in the dialog
  });
  const shareError =
    share.error &&
    (share.error.message === NOT_SAVED ? NOT_SAVED : errorMessage(share.error, NOT_SAVED));

  const copyNoteId = useId();
  const pdf = useMinutesPdf();
  const word = useMinutesWord();
  const [withPrivate, setWithPrivate] = useState(false);
  const downloadWord = async () => {
    const include = type.hasPrivateNotes && withPrivate;
    // Private notes are not part of a share: what was just typed is saved first.
    if (include && !(await (confidential.current?.flush() ?? true))) {
      toast.error(NOT_SAVED);
      return;
    }
    word.mutate({ meetingId: meeting.id, withPrivate: include });
  };
  // Both ask the server, so what is typed since the share cannot slip in.
  const copy = async () => {
    try {
      await copyMinutes(() => meetingsService.sharedMinutes(meeting.id));
      toast.success("Minutes copied");
    } catch {
      toast.error("Could not copy the minutes. Try again, or download the PDF.");
    }
  };

  const shareLabel = type.shareLabel(name);
  // A Project Manager paired since, or stopped, gets squad minutes only with another share.
  const byDeadline = meeting.release_due_at !== null;
  const waiting =
    type.heldWith === "squad" && !byDeadline && projectManager && !projectManager.shared_at;
  const upToDate = meeting.shared_at !== null && !meeting.edited_since_share && !waiting;
  // The server refuses a share until every carried task is checked; say so before it is pressed.
  const pending = readOnly || upToDate ? [] : meeting.action_items.filter(unchecked);
  const primary = (
    <Button
      type="button"
      size="control"
      className={cn("shrink-0", isMobile && "w-full")}
      variant={upToDate ? "outline" : "default"}
      disabled={!meeting.can_share || upToDate || share.isPending}
      onClick={(event) => {
        // A reason typed and not yet saved is saved by the share itself.
        const open = pending.find(({ id }) => !items.reviews[id]?.reason.trim());
        if (open) return goToCheck(open.id);
        focusAfterRef.current = event.currentTarget;
        share.reset();
        setDialog("share");
      }}
    >
      {upToDate ? (
        <CheckCircle2 className="mr-1.5 h-4 w-4" aria-hidden="true" />
      ) : (
        <Share2 className="mr-1.5 h-4 w-4" aria-hidden="true" />
      )}
      {upToDate ? "Shared" : meeting.shared_at ? "Share again" : shareLabel}
    </Button>
  );

  const fields: FieldsProps = { meeting, value, change, leave, set, refused, readOnly };
  const labelOf = (field: string) => fieldLabel(meeting, field);
  const guide = meeting.template.guide && (
    <QuestionGuide guide={meeting.template.guide} day={meeting.occurred_on} open={!isNarrow} />
  );
  const { attendees, counterparty } = meeting;
  // Kept while typing, so the action rows are not drawn again.
  const owners = useMemo(() => {
    const members = type.members({ attendees, counterparty }, name);
    return [
      { id: user!.id, name: user!.full_name || user!.username },
      ...members.flatMap((person) =>
        person.user === null ? [] : [{ id: person.user, name: person.name }]
      ),
    ];
  }, [user, type, attendees, counterparty, name]);
  // The guests are the HBPR and Project Manager of today, whoever sat in the meeting.
  const hasHbpr = meeting.guests.some((person) => person.role === "hrbp");
  const notReleased = byDeadline && !meeting.shared_at && (projectManager || hasHbpr);
  const checkFirst = pending.length > 0 && (
    <p className="text-tone-warning-text basis-full text-xs text-pretty">
      {pending.length} carried {pending.length === 1 ? "task" : "tasks"} to check before sharing.
      {notReleased && " Until then the report will not go to the Project Manager and HBPR."}{" "}
      <Button
        type="button"
        variant="link"
        size="xs"
        className={cn("h-auto px-0", touchTarget)}
        onClick={() => goToCheck(pending[0].id)}
      >
        Go to task
      </Button>
    </p>
  );

  return (
    <div className="min-h-full">
      <header className="border-border bg-card sticky top-0 z-20 border-b">
        <div
          // ds-allow-hardcode: TL Scorecard page width, as in the existing layout
          className="mx-auto flex max-w-[1360px] flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 sm:px-6 lg:px-8"
        >
          <Button
            asChild
            variant="ghost"
            size="control-icon-sm"
            className={cn("-ml-2 shrink-0", touchTargetIcon)}
          >
            <Link to={type.listPath} aria-label="Back to meetings">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
          {type.icon === "group" ? (
            <IconWell tone="info" size="md">
              <Users className="h-4 w-4" />
            </IconWell>
          ) : (
            <UserAvatar name={name} size="md" colorSeed={avatarSeed(name)} />
          )}
          <div className="min-w-0 flex-1">
            <h1
              ref={heading}
              tabIndex={-1}
              className="truncate text-base font-semibold tracking-tight outline-hidden sm:text-lg"
            >
              {name}
            </h1>
            <p className="text-muted-foreground truncate text-xs">
              {MEETING_NOUN[meeting.meeting_type]} ·{" "}
              <span className="tabular-nums">{formatDateDDMMYYYY(meeting.occurred_on)}</span>
            </p>
          </div>
          <div
            className={cn(
              "flex flex-wrap items-center gap-x-4 gap-y-1 max-md:order-last max-md:basis-full",
              // Its reason needs a line of its own beside the name and the buttons.
              autosave.status === "failed" && "order-last basis-full"
            )}
          >
            {!readOnly && (
              <SaveStatus
                {...autosave}
                labelOf={labelOf}
                onRetry={() => void autosave.flush()}
                onShowConflict={() => conflictNotice.current?.focus()}
              />
            )}
            <Deadline meeting={meeting} />
          </div>
          {!isMobile && primary}
          {/* Not modal: its focus trap would fight the one of the dialog it opens. */}
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button
                ref={menuButton}
                type="button"
                variant="ghost"
                size="control-icon-sm"
                className={cn("shrink-0", touchTargetIcon)}
                aria-label="More actions"
              >
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuItem
                disabled={!meeting.shared_at}
                aria-describedby={copyNoteId}
                onSelect={() => void copy()}
              >
                <Copy className="mr-2 h-4 w-4" aria-hidden="true" />
                Copy minutes
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!meeting.shared_at || pdf.isPending}
                aria-describedby={copyNoteId}
                onSelect={() => pdf.mutate(meeting.id)}
              >
                <Download className="mr-2 h-4 w-4" aria-hidden="true" />
                Download PDF
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!meeting.shared_at || word.isPending}
                aria-describedby={copyNoteId}
                onSelect={() => void downloadWord()}
              >
                <FileText className="mr-2 h-4 w-4" aria-hidden="true" />
                Download Word
              </DropdownMenuItem>
              {type.hasPrivateNotes && meeting.shared_at && (
                <DropdownMenuCheckboxItem
                  checked={withPrivate}
                  onCheckedChange={setWithPrivate}
                  // The menu stays open: the download is the next thing to press.
                  onSelect={(event) => event.preventDefault()}
                >
                  Include my private notes
                </DropdownMenuCheckboxItem>
              )}
              <p id={copyNoteId} className="text-muted-foreground px-2 pb-1.5 text-xs text-pretty">
                {meeting.shared_at
                  ? `Each holds the minutes as you last shared them.${
                      type.hasPrivateNotes && withPrivate
                        ? " The Word file also holds your private notes."
                        : ""
                    }`
                  : "Share the minutes first: each holds only what was shared."}
              </p>
              {/* The server refuses to discard what was shared or released. */}
              {!meeting.shared_at && !meeting.finalised_at && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-tone-danger-text focus:text-tone-danger-text"
                    onSelect={() => {
                      focusAfterRef.current = menuButton.current;
                      setDialog("discard");
                    }}
                  >
                    <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
                    Discard meeting
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          {!isMobile && checkFirst}
        </div>
      </header>

      {/* ds-allow-hardcode: TL Scorecard page width, as in the existing layout */}
      <div className="mx-auto grid max-w-[1360px] items-start gap-5 px-4 py-5 sm:px-6 lg:px-8 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-5">
          {meeting.read_only && (
            <InfoCallout
              tone="warning"
              icon={<Lock className="h-4 w-4" />}
              label={meeting.read_only}
            />
          )}
          {meeting.released && (
            <details aria-label="Report as released" className={cn(SCORECARD_CARD_CLASS, "p-0")}>
              <summary className="focus-visible:ring-ring cursor-pointer rounded-[inherit] px-4 py-3 text-sm font-semibold outline-hidden focus-visible:ring-2">
                Report as released
              </summary>
              <div className="border-line-subtle space-y-3 border-t px-4 py-3">
                <p className="text-muted-foreground text-xs">
                  This copy was released and does not change. The page below shows the tasks as they
                  stand today.
                </p>
                <MeetingMinutes
                  meetingId={meeting.id}
                  minutes={meeting.released}
                  text=""
                  downloads={false}
                />
              </div>
            </details>
          )}
          {meeting.edited_since_share && !readOnly && (
            <InfoCallout
              tone="info"
              icon={<History className="h-4 w-4" />}
              label={`Changed since you shared it. ${
                byDeadline
                  ? "Your squad keeps the earlier text until you share again; any HBPR and Project Manager get the last complete report at the deadline."
                  : "Readers keep the earlier text until you share again."
              } Marking a task done can cause this too.`}
            />
          )}
          <ConflictNotice
            ref={conflictNotice}
            conflicts={autosave.conflicts}
            labelOf={labelOf}
            onResolve={(field, choice) => autosave.resolve(field as keyof MeetingFields, choice)}
          />
          {isNarrow && guide}
          <fieldset
            className={cn(
              SCORECARD_CARD_CLASS,
              "divide-line-subtle min-w-0 divide-y overflow-hidden p-0"
            )}
          >
            <legend className="sr-only">Minutes</legend>
            <Names meeting={meeting} />
            <Fields {...fields} />
            <ActionItems
              meeting={meeting}
              state={items}
              owners={owners}
              flagHint={
                projectManager === null ? "No Project Manager is paired right now." : type.flagHint
              }
            />
            {type.hasPmNote && (projectManager !== null || sentNote || noteDraft) && (
              <PmNote
                name={
                  projectManager === undefined
                    ? "Your Project Manager"
                    : (projectManager?.name ?? null)
                }
                unreadable={(projectManager && readers.data?.pm_note_error) || null}
                stored={meeting.pm_note}
                draft={noteDraft ?? sentNote}
                readOnly={readOnly}
                refused={noteUnsent ? null : refusedText(refused, "pm_note")}
                onDraft={setNoteDraft}
                onSend={() => {
                  set("pm_note", (noteDraft ?? sentNote).trim());
                  setNoteDraft(null);
                  void autosave.flush(); // also when the same words were refused before
                }}
              />
            )}
          </fieldset>
          {type.hasPrivateNotes && (
            <ConfidentialPanel
              ref={confidential}
              meetingId={meeting.id}
              readOnly={readOnly}
              onUnsaved={setPrivateUnsaved}
            />
          )}
        </div>
        <aside aria-label="Beside the meeting" className="min-w-0 space-y-5 xl:sticky xl:top-20">
          {!isNarrow && guide}
          <MeetingSharing
            meeting={meeting}
            className={cn(SCORECARD_CARD_CLASS, "overflow-hidden p-0")}
          />
        </aside>
      </div>

      {isMobile && (!readOnly || meeting.can_share) && !upToDate && (
        <div className="border-border bg-card sticky bottom-0 z-20 border-t px-4 py-2.5">
          {checkFirst}
          {primary}
        </div>
      )}

      <ConfirmDialog
        open={dialog === "share"}
        onOpenChange={(open) => !open && setDialog(null)}
        title={
          meeting.shared_at
            ? meeting.edited_since_share
              ? "Share the new version?"
              : "Share again?"
            : `${shareLabel}?`
        }
        description={[
          type.heldWith === "squad"
            ? squadShareText(projectManager, hasHbpr, byDeadline, meeting.finalised_at !== null)
            : `${name} gets the tasks of this 1-on-1 only, at once${meeting.shared_at ? "." : ", with an alert."}`,
          meeting.shared_at
            ? meeting.edited_since_share && "The new text replaces the earlier one."
            : !readOnly &&
              "After that this meeting can no longer be deleted, but you can edit it and share again.",
        ]
          .filter(Boolean)
          .join(" ")}
        confirmLabel={meeting.shared_at ? "Share again" : shareLabel}
        isConfirming={share.isPending}
        onConfirm={() => share.mutate()}
      >
        <div className="space-y-2">
          {meeting.shared_at && type.shareRoles.length > 0 && (
            <p className="text-muted-foreground text-sm">
              If you already shared it with your Project Manager by hand, they read the new version
              too.
            </p>
          )}
          {(type.heldWith !== "squad" || projectManager !== null) && (
            <p className="text-muted-foreground text-sm">{type.notIncluded}</p>
          )}
          <ErrorText className="text-sm">{shareError}</ErrorText>
        </div>
      </ConfirmDialog>
      {dialog === "discard" && (
        <DiscardDialog
          meetingId={meeting.id}
          onOpenChange={(open) => !open && setDialog(null)}
          onDiscarded={() => {
            guard.release();
            autosave.discard();
            toast.success("Meeting discarded");
            refreshAfterMeeting(client);
            void navigate(type.listPath, { replace: true });
          }}
        />
      )}
      {guard.dialog}
    </div>
  );
};
