import React, { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { PageShell } from "@/components/layout/PageShell";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LoadingCard } from "@/components/ui/LoadingCard";
import { SegmentedSwitch } from "@/components/ui/SegmentedSwitch";
import { Textarea } from "@/components/ui/textarea";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { cn } from "@/lib/utils";
import { MEETING_NOUN, TOPICS } from "../components/meetings/meetingMeta";
import { LIVE_MEETING_TYPES, meetingType } from "../components/meetings/meetingTypes";
import { useLeaveGuard } from "../components/meetings/useLeaveGuard";
import { errorMessage } from "../components/records/errorMessage";
import { SCORECARD_CARD_CLASS } from "../components/scorecard/primitives";
import { bulletsToText, textToBullets } from "../hooks/meetingBullets";
import { meetingsService, staleRow } from "../services/meetingsService";
import type { LiveMeetingType, MeetingTemplate, MeetingTemplateVersion } from "../types/meetings";

const QUERY_KEY = ["tl-scorecard", "meeting-templates"];
const TYPES = LIVE_MEETING_TYPES.map((value) => ({ value, label: MEETING_NOUN[value] }));
const GROUPS = [
  { key: "core", label: "Every month" },
  { key: "odd", label: "Odd months" },
  { key: "even", label: "Even months" },
] as const;

// The limits of `meeting_template.py`; the server refuses what is over them.
const MAX_HEADING = 80;
const MAX_HINT = 200;
const MAX_QUESTIONS = 8;
const MAX_QUESTION = 300;

/** The texts as typed: the questions of a group are the lines of one box. */
interface Draft {
  sections: MeetingTemplate["sections"];
  guide: Record<(typeof GROUPS)[number]["key"], string> | null;
}

// The keys are named one by one: the database does not keep their order.
const toDraft = ({ sections, guide }: MeetingTemplate): Draft => ({
  sections: sections.map(({ key, heading, hint }) => ({ key, heading, hint })),
  guide: guide && {
    core: bulletsToText(guide.core),
    odd: bulletsToText(guide.odd),
    even: bulletsToText(guide.even),
  },
});
const toTexts = ({ sections, guide }: Draft): MeetingTemplate => ({
  sections: sections.map(({ key, heading, hint }) => ({
    key,
    heading: heading.trim(),
    hint: hint.trim(),
  })),
  guide: guide && {
    core: textToBullets(guide.core),
    odd: textToBullets(guide.odd),
    even: textToBullets(guide.even),
  },
});
const same = (a: Draft, b: Draft) => JSON.stringify(toTexts(a)) === JSON.stringify(toTexts(b));

const length = (text: string) => [...text.trim()].length;
const headingError = (text: string) => {
  if (!text.trim()) return "Every section needs a heading.";
  return length(text) > MAX_HEADING ? `Use at most ${MAX_HEADING} characters.` : null;
};
const hintError = (text: string) =>
  length(text) > MAX_HINT ? `Use at most ${MAX_HINT} characters.` : null;
const questionsError = (text: string) => {
  const questions = textToBullets(text);
  if (questions.length > MAX_QUESTIONS) return `Use at most ${MAX_QUESTIONS} questions.`;
  const long = questions.findIndex((question) => length(question) > MAX_QUESTION);
  return long === -1 ? null : `Question ${long + 1} is longer than ${MAX_QUESTION} characters.`;
};
const hasError = ({ sections, guide }: Draft) =>
  sections.some(({ heading, hint }) => headingError(heading) || hintError(hint)) ||
  Object.values(guide ?? {}).some(questionsError);

/** What the section is for. The heading below it can change; this cannot. */
const sectionName = (key: string, index: number) => {
  const topic = TOPICS.find(({ value }) => key === `topic_${value}`);
  return topic ? `Topic ${topic.label}` : `Section ${index + 1}`;
};

const TextField: React.FC<{
  label: string;
  value: string;
  error: string | null;
  help?: string;
  onChange: (value: string) => void;
  multiline?: boolean;
}> = ({ label, value, error, help, onChange, multiline }) => {
  const id = useId();
  const field = {
    id,
    value,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      onChange(event.target.value),
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? `${id}-error` : help ? `${id}-help` : undefined,
  };
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {multiline ? <Textarea {...field} className="field-sizing-content" /> : <Input {...field} />}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-tone-danger-text text-xs">
          {error}
        </p>
      ) : (
        help && (
          <p id={`${id}-help`} className="text-muted-foreground text-xs">
            {help}
          </p>
        )
      )}
    </div>
  );
};

/** As the Line Manager sees it while the meeting is held. */
const Preview: React.FC<{ draft: Draft }> = ({ draft }) => {
  const { sections, guide } = toTexts(draft);
  const titleId = useId();
  return (
    <section
      aria-labelledby={titleId}
      className={cn(
        SCORECARD_CARD_CLASS,
        "divide-line-subtle divide-y overflow-hidden p-0 xl:sticky xl:top-4"
      )}
    >
      <h2 id={titleId} className="bg-muted/40 px-4 py-2.5 text-sm font-semibold">
        Preview
      </h2>
      {sections.map(({ key, heading, hint }, index) => (
        <div key={key} className="space-y-1 px-4 py-4">
          {key.startsWith("topic_") && (
            <p className="text-muted-foreground text-xs">{sectionName(key, index)}</p>
          )}
          <h3 className="text-base font-semibold break-words">{heading || "…"}</h3>
          <p className="text-muted-foreground text-xs break-words">{hint}</p>
          <p
            aria-hidden="true"
            className="border-line-subtle text-muted-foreground mt-2 rounded-lg border border-dashed px-3 py-3 text-sm"
          >
            One point per line
          </p>
        </div>
      ))}
      {guide && (
        <div className="space-y-4 px-4 py-4">
          <h3 className="text-sm font-semibold">Question guide</h3>
          {GROUPS.map(({ key, label }) => (
            <div key={key}>
              <h4 className="text-muted-foreground text-xs font-medium">{label}</h4>
              {guide[key].length === 0 ? (
                <p className="text-muted-foreground mt-1.5 text-sm">No questions</p>
              ) : (
                <ul className="mt-1.5 space-y-2">
                  {guide[key].map((question, index) => (
                    <li key={index} className="text-sm text-pretty break-words">
                      {question}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

const versionText = ({ version, published_at, published_by }: MeetingTemplateVersion) =>
  version === 0 || !published_at
    ? "In use: the original wording"
    : `In use: version ${version}, published ${formatDateDDMMYYYY(published_at)} by ${published_by ?? "a former admin"}`;

const TemplatesEditor: React.FC<{ rows: MeetingTemplateVersion[] }> = ({ rows }) => {
  const client = useQueryClient();
  const [type, setType] = useState<LiveMeetingType>("one_on_one");
  const [drafts, setDrafts] = useState<Partial<Record<LiveMeetingType, Draft>>>({});
  const [confirming, setConfirming] = useState(false);

  const row = rows.find(({ meeting_type }) => meeting_type === type)!;
  const current = toDraft(row.texts);
  const original = toDraft(row.original);
  const draft = drafts[type] ?? current;
  const { noun } = meetingType(type);
  const isChanged = (of: MeetingTemplateVersion) => {
    const typed = drafts[of.meeting_type];
    return typed !== undefined && !same(typed, toDraft(of.texts));
  };
  const changed = isChanged(row);
  const setDraft = (next?: Draft) => setDrafts((all) => ({ ...all, [type]: next }));
  const setSection = (index: number, extra: Partial<Draft["sections"][number]>) =>
    setDraft({
      ...draft,
      sections: draft.sections.map((section, at) =>
        at === index ? { ...section, ...extra } : section
      ),
    });

  const store = (next: MeetingTemplateVersion) =>
    client.setQueryData<MeetingTemplateVersion[]>(QUERY_KEY, (all) =>
      all?.map((old) => (old.meeting_type === next.meeting_type ? next : old))
    );
  const publish = useMutation({
    mutationFn: () =>
      meetingsService.publishTemplate({
        meeting_type: type,
        version: row.version,
        ...toTexts(draft),
      }),
    onSuccess: (next) => {
      store(next);
      setDraft(undefined);
      setConfirming(false);
      toast.success("New wording published");
    },
    // What was typed stays; the newer version is what "Discard changes" goes back to.
    onError: (error) => {
      const newer = staleRow<MeetingTemplateVersion>(error);
      if (newer) store(newer);
    },
    meta: { silentError: true }, // said in the dialog
  });

  // Nothing is saved before it is published, so leaving with changes asks.
  const guard = useLeaveGuard({ unsaved: rows.some(isChanged), save: async () => false });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedSwitch
          ariaLabel="Template"
          tone="view"
          options={TYPES}
          value={type}
          onChange={setType}
        />
        <p className="text-muted-foreground text-sm">{versionText(row)}</p>
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className={cn(SCORECARD_CARD_CLASS, "divide-line-subtle min-w-0 divide-y p-0")}>
          {draft.sections.map(({ key, heading, hint }, index) => (
            <fieldset key={key} className="min-w-0 space-y-3 px-4 py-4 sm:px-6">
              <legend className="text-muted-foreground float-left mb-3 w-full text-xs font-medium">
                {sectionName(key, index)}
              </legend>
              <TextField
                label="Heading"
                value={heading}
                error={headingError(heading)}
                onChange={(value) => setSection(index, { heading: value })}
              />
              <TextField
                label="Hint"
                value={hint}
                error={hintError(hint)}
                onChange={(value) => setSection(index, { hint: value })}
                multiline
              />
            </fieldset>
          ))}
          {draft.guide && (
            <fieldset className="min-w-0 space-y-3 px-4 py-4 sm:px-6">
              <legend className="text-muted-foreground float-left mb-3 w-full text-xs font-medium">
                Question guide, one question per line
              </legend>
              {GROUPS.map(({ key, label }) => (
                <TextField
                  key={key}
                  label={label}
                  value={draft.guide![key]}
                  error={questionsError(draft.guide![key])}
                  onChange={(value) =>
                    setDraft({ ...draft, guide: { ...draft.guide!, [key]: value } })
                  }
                  multiline
                />
              ))}
            </fieldset>
          )}
          <div className="space-y-3 px-4 py-4 sm:px-6">
            <p className="text-muted-foreground text-xs text-pretty">
              Headings are part of the minutes, so everybody who gets the minutes reads them. Hints
              and questions are only for the Line Manager.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="control"
                disabled={!changed || hasError(draft)}
                onClick={() => {
                  publish.reset();
                  setConfirming(true);
                }}
              >
                Publish
              </Button>
              <Button
                type="button"
                size="control"
                variant="outline"
                disabled={!changed}
                onClick={() => setDraft(undefined)}
              >
                Discard changes
              </Button>
              <Button
                type="button"
                size="control"
                variant="ghost"
                disabled={same(draft, original)}
                onClick={() => setDraft(original)}
              >
                Restore the original
              </Button>
            </div>
          </div>
        </div>
        <Preview draft={draft} />
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Publish this wording for every new ${noun}?`}
        description="Meetings started from now on use it. Meetings already started, and minutes already shared, keep the wording they have."
        confirmLabel="Publish"
        isConfirming={publish.isPending}
        onConfirm={() => publish.mutate()}
      >
        {publish.isError && (
          <p role="alert" className="text-tone-danger-text text-sm">
            {errorMessage(publish.error)}
            {staleRow(publish.error) !== null &&
              " Your words are still on the page. Publish again to replace the newer wording, or discard your changes to see it."}
          </p>
        )}
      </ConfirmDialog>
      {guard.dialog}
    </div>
  );
};

/** Admins change the words around the meeting fields. The fields themselves are fixed in the code. */
export const MeetingTemplatesPage: React.FC = () => {
  const templates = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => meetingsService.listTemplates(),
    meta: { silentError: true }, // the page shows it
  });
  return (
    <PageShell
      title="Meeting templates"
      subtitle="The wording Line Managers see in 1-on-1s and squad meetings"
    >
      {templates.data ? (
        <TemplatesEditor rows={templates.data} />
      ) : templates.isError ? (
        <ErrorCard title="Could not load the templates" onRetry={() => void templates.refetch()} />
      ) : (
        <LoadingCard />
      )}
    </PageShell>
  );
};
