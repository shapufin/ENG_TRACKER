import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import type { SharedMinutes } from "@/types/meetingMinutes";

const MAX_CLIENTS = 3;

/** A squad serves many clients, so the header names a few and counts the rest. */
const shortList = (names: string[]) =>
  names.length > MAX_CLIENTS
    ? `${names.slice(0, MAX_CLIENTS).join(", ")} +${names.length - MAX_CLIENTS} more`
    : names.join(", ");

/** The people and clients of a meeting, labelled; what is missing is left out. */
export const headerRows = (header: SharedMinutes["header"]) =>
  [
    { label: "Client", value: header.clients && shortList(header.clients) },
    { label: "Manager", value: header.manager },
    { label: "Line Manager", value: header.line_manager },
    { label: "HBPR", value: header.hbpr },
    { label: "Project Manager", value: header.project_manager },
  ].filter((row): row is { label: string; value: string } => Boolean(row.value));

/** Who, until when and how far, for the line under or after an action. */
export const actionFacts = ({
  owner,
  due_date,
  status,
}: Pick<SharedMinutes["action_items"][number], "owner" | "due_date" | "status">) =>
  [owner, due_date && `due ${formatDateDDMMYYYY(due_date)}`, status].filter(
    (fact): fact is string => Boolean(fact)
  );

type Item = SharedMinutes["action_items"][number];

/** The tasks under their headings: one list, or for an employee's copy what is done and what is next. */
export const taskGroups = ({ tasks_only, action_items }: SharedMinutes) =>
  tasks_only
    ? [
        { title: "Done", items: action_items.filter((item: Item) => item.status === "Closed") },
        {
          title: "Next action points",
          items: action_items.filter((item: Item) => item.status !== "Closed"),
        },
      ].filter((group) => group.items.length > 0)
    : action_items.length > 0
      ? [{ title: "Tasks", items: action_items }]
      : [];
