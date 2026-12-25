import { actionFacts } from "@/components/meetings/minutesFacts";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import type { SharedMinutes } from "@/types/meetingMinutes";
import type { SharedMinutesAnswer } from "../../types/meetings";
import { MEETING_NOUN } from "./meetingMeta";

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const escape = (text: string) => text.replace(/[&<>"]/g, (char) => ENTITIES[char]);
const list = (lines: string[]) => `<ul>${lines.map((line) => `<li>${line}</li>`).join("")}</ul>`;

const titleOf = ({ meeting_type, header, date }: SharedMinutes) =>
  [
    `${MEETING_NOUN[meeting_type]} minutes`,
    header.employee ?? header.team,
    formatDateDDMMYYYY(date),
  ]
    .filter(Boolean)
    .join(", ");

function toHtml(minutes: SharedMinutes): string {
  const parts: [string, string[]][] = [
    ["Summary", minutes.summary.map(({ label, value }) => `${label}: ${value}`)],
    [
      "Attendance",
      minutes.attendance.map(
        ({ name, role, status }) =>
          `${name}${role ? ` (${role})` : ""}${status ? `: ${status}` : ""}`
      ),
    ],
    ...minutes.sections.map(({ heading, bullets }): [string, string[]] => [heading, bullets]),
    [
      "Action items",
      minutes.action_items.map((item) => `${item.text} (${actionFacts(item).join(", ")})`),
    ],
  ];
  return [
    `<h2>${escape(titleOf(minutes))}</h2>`,
    ...parts
      .filter(([, lines]) => lines.length > 0)
      .map(([heading, lines]) => `<h3>${escape(heading)}</h3>${list(lines.map(escape))}`),
  ].join("");
}

/**
 * Copies the shared minutes as formatted text, with a plain version for programs that take no
 * formatting. `load` asks the server: the clipboard gets its request at once, because a browser
 * may refuse one that comes only after the answer.
 */
export async function copyMinutes(load: () => Promise<SharedMinutesAnswer>): Promise<void> {
  const answer = load().then(({ summary, minutes }) => {
    if (!minutes) throw new Error("Nothing is shared yet.");
    return { html: toHtml(minutes), plain: `${titleOf(minutes)}\n\n${summary}` };
  });
  if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
    const { plain } = await answer;
    await navigator.clipboard.writeText(plain);
    return;
  }
  const part = (type: string, pick: (texts: { html: string; plain: string }) => string) =>
    answer.then((texts) => new Blob([pick(texts)], { type }));
  await navigator.clipboard.write([
    new ClipboardItem({
      "text/html": part("text/html", ({ html }) => html),
      "text/plain": part("text/plain", ({ plain }) => plain),
    }),
  ]);
}
