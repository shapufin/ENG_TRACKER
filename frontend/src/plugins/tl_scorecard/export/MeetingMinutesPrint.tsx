import { headerRows, taskGroups } from "@/components/meetings/minutesFacts";
import { PrintCover } from "@/export/components/PrintCover";
import { PrintTable } from "@/export/components/PrintTable";
import type { PrintBodyProps } from "@/export/printBodies";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import type { SharedMinutes } from "@/types/meetingMinutes";
import { MEETING_NOUN } from "../components/meetings/meetingMeta";

type MinutesPayload = {
  subject: string;
  period: string;
  viewer: string;
  generated_at: string;
  minutes: SharedMinutes;
};

const Facts = ({ rows }: { rows: { label: string; value: string }[] }) => (
  <dl className="print-minutes-facts">
    {rows.map(({ label, value }) => (
      <div key={label}>
        <dt>{label}</dt>
        <dd>{value}</dd>
      </div>
    ))}
  </dl>
);

/** The shared minutes in the version of the person who prints them. Long ones run over pages. */
export default function MeetingMinutesPrint({ payload }: PrintBodyProps) {
  const { subject, viewer, generated_at, minutes } = payload as MinutesPayload;
  const { header, summary, attendance, sections, action_items } = minutes;
  const names = headerRows(header);
  // Only the version for the Project Manager and the HBPR says it at all.
  const showsEscalation = action_items.some((item) => item.escalate !== undefined);
  return (
    <>
      <PrintCover
        title="Meeting Minutes"
        subject={`${MEETING_NOUN[minutes.meeting_type]} · ${subject}`}
        period={formatDateDDMMYYYY(minutes.date)}
        viewer={viewer}
        generatedAt={generated_at}
        confidentiality="Confidential · For the people it was shared with"
      />
      {names.length > 0 && <Facts rows={names} />}
      {summary.length > 0 && (
        <section className="print-minutes-part">
          <h2>Summary</h2>
          <Facts rows={summary} />
        </section>
      )}
      {attendance.length > 0 && (
        <section className="print-minutes-part">
          <h2>Attendance</h2>
          <ul>
            {attendance.map(({ name, role, status }, index) => (
              <li key={index}>
                {name}
                {role && ` (${role})`}
                {status && `: ${status}`}
              </li>
            ))}
          </ul>
        </section>
      )}
      {sections.map(({ key, heading, bullets }) => (
        <section key={key} className="print-minutes-part">
          <h2>{heading}</h2>
          <ul>
            {bullets.map((bullet, index) => (
              <li key={index}>{bullet}</li>
            ))}
          </ul>
        </section>
      ))}
      {minutes.tasks_only && action_items.length === 0 && <p>No tasks were recorded.</p>}
      {taskGroups(minutes).map(({ title, items }) => (
        <section key={title} className="print-minutes-part">
          <h2>{title === "Tasks" ? "Action items" : title}</h2>
          <PrintTable
            rows={items.map((item, index) => ({ ...item, index }))}
            rowKey={(item) => item.index}
            columns={[
              {
                id: "action",
                label: "Action",
                width: "44%",
                cell: (item) => (item.reason ? `${item.text} (Reason: ${item.reason})` : item.text),
              },
              { id: "owner", label: "Owner", cell: (item) => item.owner ?? "—" },
              {
                id: "due",
                label: "Due",
                cell: (item) => (item.due_date ? formatDateDDMMYYYY(item.due_date) : "—"),
              },
              { id: "status", label: "Status", cell: (item) => item.status },
              ...(showsEscalation
                ? [
                    {
                      id: "escalate",
                      label: "Escalated",
                      cell: (item: { escalate?: boolean }) => (item.escalate ? "Yes" : "—"),
                    },
                  ]
                : []),
            ]}
          />
        </section>
      ))}
    </>
  );
}
