import React, { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  History,
  Lock,
  MoreHorizontal,
  Share2,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { UserAvatar } from "@/components/calendar/UserAvatar";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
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
import { useActionItems } from "../../hooks/useActionItems";
import {
  meetingFields,
  useMeetingAutosave,
  type MeetingFields,
} from "../../hooks/useMeetingAutosave";
import { meetingsService, staleRow } from "../../services/meetingsService";
import type { LiveMeeting } from "../../types/meetings";
import { errorMessage } from "../records/errorMessage";
import { MeetingSharing } from "../records/MeetingSharing";
import { SCORECARD_CARD_CLASS } from "../scorecard/primitives";
import { ActionItems } from "./ActionItems";
import { ConfidentialPanel, type ConfidentialHandle } from "./ConfidentialPanel";
import { ConflictNotice } from "./ConflictNotice";
import { DiscardDialog } from "./DiscardDialog";
import { MEETINGS_PATH, deadlineOf, fieldLabel, meetingKey } from "./meetingMeta";
import { OneOnOneFields } from "./OneOnOneFields";
import { QuestionGuide } from "./QuestionGuide";
import { SaveStatus } from "./SaveStatus";
import { PmNote, TeamFields } from "./TeamFields";
import { useLeaveGuard } from "./useLeaveGuard";

type Autosave = ReturnType<typeof useMeetingAutosave<LiveMeeting, MeetingFields>>;

export interface FieldsProps extends Pick<Autosave, "value" | "change" | "leave"> {
  meeting: LiveMeeting;
  /** For a click: nothing more is typed, so it is saved at once. */
  set: Autosave["change"];
}

const NOT_SAVED =
  "Something is not saved yet, so nothing was shared. Check the page and try again.";

/** The time, once a minute: the deadline passes while the page is open. */
const useNow = () => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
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
const Names: React.FC<{ meeting: LiveMeeting }> = ({ meeting: { header } }) => {
  const rows = [
    ["Client", header.clients.join(", ")],
    ["Manager", header.manager],
    ["Line Manager", header.line_manager],
    ["HBPR", header.hbpr],
    ["Project Manager", header.project_manager],
  ].filter((row): row is [string, string] => Boolean(row[1]));
  return (
    <dl className="flex flex-wrap gap-x-8 gap-y-3 px-4 py-4 sm:px-6">
      {rows.map(([label, name]) => (
        <div key={label} className="min-w-0">
          <dt className="text-muted-foreground text-xs">{label}</dt>
          <dd className="text-sm font-medium break-words">{name}</dd>
        </div>
      ))}
    </dl>
  );
};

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
  const isSquad = meeting.meeting_type === "team_meeting";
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
  const { value, change, leave } = autosave;
  const set: Autosave["change"] = (field, next) => {
    change(field, next);
    leave(field);
  };

  const items = useActionItems(meeting);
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
  const share = useMutation({
    mutationFn: async () => {
      const saved = await Promise.all([items.flush(), autosave.flush()]);
      if (!saved.every(Boolean)) throw new Error(NOT_SAVED);
      return meetingsService.share(meeting.id, client.getQueryData<LiveMeeting>(key)!.revision);
    },
    onSuccess: async (row) => {
      await store(row);
      setDialog(null);
      toast.success(isSquad ? "Shared with the squad" : `Shared with ${meeting.header.employee}`);
      void client.invalidateQueries({ queryKey: ["tl-scorecard", "records"] });
      void client.invalidateQueries({ queryKey: ["tl-scorecard", "scorecard"] });
    },
    onError: async (error) => {
      const current = staleRow<LiveMeeting>(error);
      if (current) await store(current);
    },
    meta: { silentError: true }, // said in the dialog
  });
  const shareError =
    share.error &&
    (share.error.message === NOT_SAVED ? NOT_SAVED : errorMessage(share.error, NOT_SAVED));

  const name = (isSquad ? meeting.header.team : meeting.header.employee) ?? "Former member";
  const shareLabel = `Share with ${isSquad ? "squad" : name.split(" ")[0]}`;
  const upToDate = meeting.shared_at !== null && !meeting.edited_since_share;
  const primary = (
    <Button
      type="button"
      size="control"
      className={cn("shrink-0", isMobile && "w-full")}
      variant={upToDate ? "outline" : "default"}
      disabled={readOnly || upToDate || share.isPending}
      onClick={() => {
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

  const fields: FieldsProps = { meeting, value, change, leave, set };
  const guide = meeting.template.guide && (
    <QuestionGuide guide={meeting.template.guide} day={meeting.occurred_on} open={!isNarrow} />
  );
  const members = isSquad
    ? meeting.attendees.filter((person) => person.role === "member")
    : [{ user: meeting.counterparty, name }];
  const owners = [
    { id: user!.id, name: meeting.header.line_manager ?? "Line Manager" },
    ...members.flatMap((person) =>
      person.user === null ? [] : [{ id: person.user, name: person.name }]
    ),
  ];
  const projectManager = [...meeting.guests, ...meeting.attendees].find(
    (person) => person.role === "project_manager"
  );

  return (
    <div className="min-h-full">
      <header className="border-line-subtle bg-card sticky top-0 z-20 border-b shadow-[var(--shadow-card)]">
        <div
          // ds-allow-hardcode: TL Scorecard page width, as in the existing layout
          className="mx-auto flex max-w-[1360px] flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 sm:px-6 lg:px-8"
        >
          <Button
            asChild
            variant="ghost"
            size="control-icon-sm"
            className="-ml-2 shrink-0 pointer-coarse:h-11 pointer-coarse:w-11"
          >
            <Link to={MEETINGS_PATH} aria-label="Back to meetings">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
          {isSquad ? (
            <IconWell tone="info" size="md">
              <Users className="h-4 w-4" />
            </IconWell>
          ) : (
            <UserAvatar name={name} size="md" colorSeed={meeting.counterparty ?? undefined} />
          )}
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-base font-semibold tracking-tight sm:text-lg">{name}</h1>
            <p className="text-muted-foreground truncate text-xs">
              {isSquad ? "Squad meeting" : "1-on-1"} ·{" "}
              <span className="tabular-nums">{formatDateDDMMYYYY(meeting.occurred_on)}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 max-md:order-last max-md:basis-full">
            <SaveStatus
              {...autosave}
              onRetry={() => void autosave.flush()}
              onShowConflict={() => conflictNotice.current?.focus()}
            />
            <Deadline meeting={meeting} />
          </div>
          {!isMobile && primary}
          {/* Not modal: its focus trap would fight the one of the dialog it opens. */}
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="control-icon-sm"
                className="shrink-0 pointer-coarse:h-11 pointer-coarse:w-11"
                aria-label="More actions"
              >
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setDialog("discard")}>
                <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
                Discard meeting
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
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
          {meeting.edited_since_share && (
            <InfoCallout
              tone="info"
              icon={<History className="h-4 w-4" />}
              label="Changed since you shared it. Readers keep the earlier text until you share again. Closing an action can cause this too."
            />
          )}
          <ConflictNotice
            ref={conflictNotice}
            conflicts={autosave.conflicts}
            labelOf={(field) => fieldLabel(meeting, field)}
            onResolve={(field, choice) => autosave.resolve(field as keyof MeetingFields, choice)}
          />
          {isNarrow && guide}
          <fieldset
            disabled={readOnly}
            className={cn(
              SCORECARD_CARD_CLASS,
              "divide-line-subtle min-w-0 divide-y overflow-hidden p-0"
            )}
          >
            <legend className="sr-only">Minutes</legend>
            <Names meeting={meeting} />
            {isSquad ? <TeamFields {...fields} /> : <OneOnOneFields {...fields} />}
            <ActionItems meeting={meeting} state={items} owners={owners} />
            {isSquad && (projectManager || sentNote) && (
              <PmNote
                name={projectManager?.name ?? "Your Project Manager"}
                stored={meeting.pm_note}
                draft={noteDraft ?? sentNote}
                onDraft={setNoteDraft}
                onSend={() => {
                  set("pm_note", (noteDraft ?? sentNote).trim());
                  setNoteDraft(null);
                  void autosave.flush(); // also when the same words were refused before
                }}
              />
            )}
          </fieldset>
          {!isSquad && (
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

      {isMobile && (
        <div className="border-line-subtle bg-card sticky bottom-0 z-20 border-t px-4 py-2.5">
          {primary}
        </div>
      )}

      <ConfirmDialog
        open={dialog === "share"}
        onOpenChange={(open) => !open && setDialog(null)}
        title={meeting.shared_at ? "Share the new version?" : `${shareLabel}?`}
        description={`${isSquad ? "Your squad and its HBPR" : name} can read the minutes at once${
          meeting.shared_at ? "; the new text replaces the earlier one." : " and get an alert."
        } ${meeting.shared_at ? "" : "After that this meeting can no longer be deleted, but you can edit it and share again."}`}
        confirmLabel={meeting.shared_at ? "Share again" : shareLabel}
        isConfirming={share.isPending}
        onConfirm={() => share.mutate()}
      >
        <div className="space-y-2">
          {meeting.shared_at && (
            <p className="text-muted-foreground text-sm">
              {isSquad
                ? "If you already shared it with your Project Manager by hand, they read the new version too."
                : "If you already shared it with your Project Manager or HBPR by hand, they read the new version too."}
            </p>
          )}
          <p className="text-muted-foreground text-sm">
            {isSquad
              ? "Not included: what is escalated and the note for your Project Manager. Your Project Manager reads the minutes only when you share them by hand."
              : "Not included: your private notes, the allocation and what is escalated. Your Project Manager and HBPR read it only when you share it with them by hand."}
          </p>
          {shareError && (
            <p role="alert" className="text-tone-danger-text text-sm">
              {shareError}
            </p>
          )}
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
            void client.invalidateQueries({ queryKey: ["tl-scorecard", "records"] });
            void client.invalidateQueries({ queryKey: ["tl-scorecard", "team-members"] });
            void client.invalidateQueries({ queryKey: ["tl-scorecard", "meeting-plans"] });
            void client.invalidateQueries({ queryKey: ["tl-scorecard", "scorecard"] });
            void navigate(MEETINGS_PATH, { replace: true });
          }}
        />
      )}
      {guard.dialog}
    </div>
  );
};
