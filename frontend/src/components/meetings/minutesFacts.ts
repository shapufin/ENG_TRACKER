import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import type { SharedMinutes } from "@/types/meetingMinutes";

/** The people and clients of a meeting, labelled; what is missing is left out. */
export const headerRows = (header: SharedMinutes["header"]) =>
  [
    { label: "Client", value: header.clients?.join(", ") },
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
