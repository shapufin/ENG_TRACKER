import React from "react";
import { Download, Flag, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { touchTarget } from "@/components/ui/controlSurface";
import type { SharedMinutes } from "@/types/meetingMinutes";
import { actionFacts, taskGroups } from "./minutesFacts";
import { useMinutesPdf } from "./useMinutesPdf";
import { useMinutesWord } from "./useMinutesWord";

type HeadingLevel = 3 | 4;

/** The server's words, as the page where the task is written says them. */
const STATUS_WORDS: Record<string, string> = {
  Open: "To do",
  Ongoing: "In progress",
  Closed: "Done",
};

const Part: React.FC<{ title: string; level: HeadingLevel; children: React.ReactNode }> = ({
  title,
  level,
  children,
}) => {
  const Heading = `h${level}` as const;
  return (
    <section className="space-y-1.5">
      <Heading className="text-sm font-semibold break-words">{title}</Heading>
      {children}
    </section>
  );
};

/** Shared minutes, read-only. `text` is what an old meeting has instead of parts. */
export const MeetingMinutes: React.FC<{
  meetingId: number;
  minutes: SharedMinutes | null | undefined;
  text: string;
  /** One below the heading that names the meeting. */
  headingLevel?: HeadingLevel;
  /** Off where the files would not be the copy on screen. */
  downloads?: boolean;
}> = ({ meetingId, minutes, text, headingLevel = 3, downloads = true }) => {
  const pdf = useMinutesPdf();
  const word = useMinutesWord();
  if (!minutes)
    return text ? (
      <p className="text-sm break-words whitespace-pre-wrap">{text}</p>
    ) : (
      <p className="text-muted-foreground text-sm">No notes to show for this meeting.</p>
    );
  const { summary, attendance, sections, action_items, tasks_only } = minutes;
  return (
    <div className="space-y-4 text-sm">
      {summary.length > 0 && (
        <dl className="flex flex-wrap gap-x-8 gap-y-2">
          {summary.map(({ label, value }) => (
            <div key={label} className="min-w-0">
              <dt className="text-muted-foreground text-xs">{label}</dt>
              <dd className="font-medium break-words">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {attendance.length > 0 && (
        <Part title="Attendance" level={headingLevel}>
          <ul aria-label="Attendance" className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
            {attendance.map(({ name, role, status }, index) => (
              <li key={index} className="break-words">
                {name}
                {role && ` (${role})`}
                {status && <span className="text-muted-foreground"> · {status}</span>}
              </li>
            ))}
          </ul>
        </Part>
      )}
      {sections.map(({ key, heading, bullets }) => (
        <Part key={key} title={heading} level={headingLevel}>
          <ul className="list-disc space-y-1 pl-5">
            {bullets.map((bullet, index) => (
              <li key={index} className="leading-relaxed break-words">
                {bullet}
              </li>
            ))}
          </ul>
        </Part>
      ))}
      {tasks_only && action_items.length === 0 && (
        <p className="text-muted-foreground">No tasks were recorded.</p>
      )}
      {taskGroups(minutes).map(({ title, items }) => (
        <Part key={title} title={title} level={headingLevel}>
          <ul aria-label={title} className="divide-line-subtle divide-y">
            {items.map((item, index) => (
              <li key={index} className="py-2 first:pt-0 last:pb-0">
                <p className="break-words">{item.text}</p>
                {item.reason && (
                  <p className="text-muted-foreground mt-0.5 text-xs break-words">
                    Reason: {item.reason}
                  </p>
                )}
                <div className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                  <span>
                    {actionFacts({
                      ...item,
                      status: STATUS_WORDS[item.status] ?? item.status,
                    }).join(" · ")}
                  </span>
                  {item.escalate && (
                    <Badge variant="warning">
                      <Flag className="mr-1 h-3 w-3" aria-hidden="true" />
                      Flagged for you
                    </Badge>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Part>
      ))}
      {downloads && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="control-sm"
            className={touchTarget}
            disabled={pdf.isPending}
            onClick={() => pdf.mutate(meetingId)}
          >
            {pdf.isPending ? (
              <Loader2
                className="mr-1.5 h-4 w-4 animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
            ) : (
              <Download className="mr-1.5 h-4 w-4" aria-hidden="true" />
            )}
            {pdf.isPending ? "Creating PDF…" : "Download PDF"}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="control-sm"
            className={touchTarget}
            disabled={word.isPending}
            onClick={() => word.mutate({ meetingId })}
          >
            {word.isPending ? (
              <Loader2
                className="mr-1.5 h-4 w-4 animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
            ) : (
              <Download className="mr-1.5 h-4 w-4" aria-hidden="true" />
            )}
            {word.isPending ? "Creating Word…" : "Download Word"}
          </Button>
        </div>
      )}
    </div>
  );
};
