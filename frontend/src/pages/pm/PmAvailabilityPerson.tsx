import { Link } from "react-router-dom";
import { monthOfLeave } from "@/lib/pmLeaveUtils";
import type { PmWorkspaceLeaveRow } from "@/services/pmWorkspaceService";
import { PmEmployeeDrawer } from "./PmEmployeeDrawer";

const LM_LINK = "text-sm text-foreground hover:text-primary font-medium hover:underline";

/** The way into a person with leave: a Line Manager's page, or an employee's drawer. */
export function PmLeaveRowPerson({
  row,
  managerIds,
  today,
  from,
  view,
}: {
  row: PmWorkspaceLeaveRow;
  managerIds: ReadonlySet<number>;
  today: string;
  from: string;
  /** What the availability page was showing, to come back to. */
  view?: unknown;
}) {
  if (row.is_line_manager && managerIds.has(row.user_id)) {
    return (
      <Link
        to={`/pm/line-managers/${row.user_id}`}
        state={{ from: "availability", view }}
        className={LM_LINK}
      >
        {row.user_name}
      </Link>
    );
  }
  const managerId = row.line_manager_ids.find((id) => managerIds.has(id));
  if (row.is_line_manager || managerId === undefined)
    return <span className="font-medium">{row.user_name}</span>;
  return (
    <PmEmployeeDrawer
      lookup={{ id: row.user_id, name: row.user_name, managerId }}
      today={today}
      initialTab="leave"
      initialLeaveMonth={monthOfLeave(row, from)}
    />
  );
}
