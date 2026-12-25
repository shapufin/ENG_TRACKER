import React from "react";
import { MessageCircleQuestion } from "lucide-react";
import type { LiveMeeting, MeetingTemplate } from "../../types/meetings";
import { RailCard } from "./RailCard";

/** Questions to ask: the core ones, plus those of an odd or even month. Never in the minutes. */
export const QuestionGuide: React.FC<{
  guide: NonNullable<MeetingTemplate["guide"]>;
  day: LiveMeeting["occurred_on"];
  open: boolean;
}> = ({ guide, day, open }) => {
  const rotation = Number(day.slice(5, 7)) % 2 === 1 ? "odd" : "even";
  return (
    <RailCard icon={MessageCircleQuestion} title="Question guide" open={open}>
      <div className="space-y-4">
        {(
          [
            ["Every month", guide.core],
            [`This month (${rotation})`, guide[rotation]],
          ] as const
        ).map(([title, questions]) => (
          <div key={title}>
            <h3 className="text-muted-foreground text-xs font-medium">{title}</h3>
            <ul className="mt-1.5 space-y-2.5">
              {questions.map((question) => (
                <li key={question} className="text-sm leading-relaxed text-pretty">
                  {question}
                </li>
              ))}
            </ul>
          </div>
        ))}
        <p className="text-muted-foreground text-xs">Only you see these questions.</p>
      </div>
    </RailCard>
  );
};
