import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import {
  TABLE_BODY_CELL_CLASS,
  TABLE_HEAD_CELL_CLASS,
  TABLE_HEAD_ROW_CLASS,
} from "@/components/ui/tableStyles";
import type { TeamAvailabilitySummary } from "@/lib/pmLeaveUtils";

/** One aggregate per team at every viewport size. */
export function PmAvailabilityResults({ teams }: { teams: TeamAvailabilitySummary[] }) {
  return (
    <Card className="overflow-hidden">
      <div className="hidden md:block">
        <table aria-label="Recorded leave" className="w-full table-fixed wrap-anywhere">
          <thead>
            <tr className={TABLE_HEAD_ROW_CLASS}>
              {["Team", "People with leave", "Approved requests", "Pending requests"].map(
                (label) => (
                  <th
                    key={label}
                    scope="col"
                    className={cn(TABLE_HEAD_CELL_CLASS, "whitespace-normal")}
                  >
                    {label}
                  </th>
                )
              )}
            </tr>
          </thead>
          <tbody>
            {teams.map((team) => {
              return (
                <tr key={team.team}>
                  <th scope="row" className={TABLE_BODY_CELL_CLASS}>
                    {team.team}
                  </th>
                  <td className={TABLE_BODY_CELL_CLASS}>{team.people}</td>
                  <td className={TABLE_BODY_CELL_CLASS}>{team.approved}</td>
                  <td className={TABLE_BODY_CELL_CLASS}>{team.pending}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <section aria-label="Recorded leave" className="divide-line-subtle divide-y md:hidden">
        {teams.map((team) => {
          return (
            <article key={team.team} className="space-y-1 px-3 py-3 text-xs wrap-anywhere">
              <h2 className="text-foreground text-sm font-semibold">{team.team}</h2>
              <p>
                {team.people} {team.people === 1 ? "person" : "people"} with leave
              </p>
              <p>
                Approved requests: {team.approved} · Pending requests: {team.pending}
              </p>
            </article>
          );
        })}
      </section>
    </Card>
  );
}
