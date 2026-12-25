import React, { useEffect, useId, useImperativeHandle } from "react";
import { useQuery } from "@tanstack/react-query";
import { Lock } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toneSurfaceClass } from "@/components/ui/tone";
import { cn } from "@/lib/utils";
import {
  confidentialFields,
  useMeetingAutosave,
  type ConfidentialFields,
} from "../../hooks/useMeetingAutosave";
import { meetingsService } from "../../services/meetingsService";
import type { ConfidentialBlock } from "../../types/meetings";
import { SCORECARD_CARD_CLASS } from "../scorecard/primitives";
import { ConflictNotice } from "./ConflictNotice";
import { ChoiceField, OptionalDate } from "./fields";
import { RISKS, confidentialKey } from "./meetingMeta";
import { SaveStatus } from "./SaveStatus";

export interface ConfidentialHandle {
  /** False when something private is still not on the server. */
  flush: () => Promise<boolean>;
}

interface PanelProps {
  meetingId: number;
  readOnly: boolean;
  /** Tells the page whether closing it would lose private words. */
  onUnsaved: (unsaved: boolean) => void;
  ref: React.Ref<ConfidentialHandle>;
}

const LABELS: Record<string, string> = {
  attrition_risk: "Attrition risk",
  key_signals: "Key signals",
  escalation_needed: "Escalation needed",
  escalation_topic: "Topic to escalate",
  escalation_date: "Date to escalate",
};

const Fields: React.FC<PanelProps & { block: ConfidentialBlock }> = ({
  meetingId,
  readOnly,
  onUnsaved,
  ref,
  block,
}) => {
  const id = useId();
  // No `storageKey`: these words are never written to the browser.
  const { value, change, leave, flush, resolve, ...saving } = useMeetingAutosave<
    ConfidentialBlock,
    ConfidentialFields
  >({
    row: block,
    fields: confidentialFields,
    save: (body) => meetingsService.saveConfidential(meetingId, body),
  });
  const unsaved = saving.status !== "idle" && saving.status !== "saved";
  useEffect(() => onUnsaved(unsaved), [onUnsaved, unsaved]);
  useImperativeHandle(ref, () => ({ flush }), [flush]);

  const set = <K extends keyof ConfidentialFields>(field: K, next: ConfidentialFields[K]) => {
    change(field, next);
    leave(field);
  };

  return (
    <fieldset disabled={readOnly} className="min-w-0 space-y-5 px-4 py-5 sm:px-6">
      <legend className="sr-only">Private notes</legend>
      <SaveStatus {...saving} onRetry={() => void flush()} />
      <ConflictNotice
        conflicts={saving.conflicts}
        labelOf={(field) => LABELS[field]}
        onResolve={(field, choice) => resolve(field as keyof ConfidentialFields, choice)}
      />
      <ChoiceField
        label="Attrition risk"
        options={RISKS}
        value={value("attrition_risk")}
        onChange={(next) => set("attrition_risk", next)}
        className="sm:max-w-sm"
      />
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-signals`}>Key signals</Label>
        <Textarea
          id={`${id}-signals`}
          value={value("key_signals")}
          onChange={(event) => change("key_signals", event.target.value)}
          onBlur={() => leave("key_signals")}
          autoComplete="off"
          className="field-sizing-content"
        />
      </div>
      <div className="flex items-center gap-2 pointer-coarse:min-h-11">
        <Checkbox
          id={`${id}-escalate`}
          checked={value("escalation_needed")}
          onCheckedChange={(checked) => set("escalation_needed", checked === true)}
        />
        <Label htmlFor={`${id}-escalate`} className="cursor-pointer">
          I need to escalate something
        </Label>
      </div>
      {value("escalation_needed") && (
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_14rem]">
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor={`${id}-topic`}>Topic to escalate</Label>
            <Input
              id={`${id}-topic`}
              maxLength={255}
              autoComplete="off"
              value={value("escalation_topic")}
              onChange={(event) => change("escalation_topic", event.target.value)}
              onBlur={() => leave("escalation_topic")}
            />
          </div>
          <OptionalDate
            id={`${id}-date`}
            label="Date to escalate"
            value={value("escalation_date")}
            onChange={(next) => set("escalation_date", next)}
          />
        </div>
      )}
    </fieldset>
  );
};

/** What only the Line Manager who writes it reads. The words about privacy are fixed on purpose. */
export const ConfidentialPanel: React.FC<PanelProps> = (props) => {
  const { meetingId } = props;
  const id = useId();
  const query = useQuery({
    queryKey: confidentialKey(meetingId),
    queryFn: () => meetingsService.getConfidential(meetingId),
    gcTime: 0, // not even in memory once the page is gone
    meta: { silentError: true },
  });
  return (
    <section
      aria-labelledby={`${id}-title`}
      className={cn(SCORECARD_CARD_CLASS, "overflow-hidden p-0")}
    >
      <div
        className={cn(
          "flex items-start gap-2.5 border-b px-4 py-3 sm:px-6",
          toneSurfaceClass.warning
        )}
      >
        <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <div>
          <h2 id={`${id}-title`} className="text-sm font-semibold">
            Private notes
          </h2>
          <p className="text-xs">Only you can read this. Never shared or exported.</p>
        </div>
      </div>
      {query.data ? (
        <Fields {...props} block={query.data} />
      ) : query.isError ? (
        <ErrorCard
          title="Could not load your private notes"
          message="Nothing is lost. Check your connection and try again."
          onRetry={() => void query.refetch()}
          className="border-0 shadow-none"
        />
      ) : (
        <div aria-busy="true" className="p-6">
          <span className="sr-only">Loading your private notes…</span>
          <div className="bg-muted/40 h-24 animate-pulse rounded-lg motion-reduce:animate-none" />
        </div>
      )}
    </section>
  );
};
