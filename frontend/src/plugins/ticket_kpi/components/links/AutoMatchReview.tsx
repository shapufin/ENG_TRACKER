import React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePermissions } from "@/context/PermissionContext";
import { usePluginPermissions } from "@/hooks/usePluginPermissions";
import { handleApiError } from "@/lib/error-handler";
import type { TicketOvertimeLink, TicketStandbyLink } from "../../types/ticketKPI";
import { ticketKPIService } from "../../services/ticketKPIService";

export const AutoMatchReview: React.FC = () => {
  const queryClient = useQueryClient();
  const { isTeamLeader, isAdmin, isSuperuser } = usePermissions();
  const { canManage } = usePluginPermissions();
  const canReview = canManage("ticket_kpi") && (isTeamLeader || isAdmin || isSuperuser);

  const {
    data: overtime = [],
    isError: overtimeFailed,
    refetch: refetchOvertime,
  } = useQuery({
    queryKey: ["ticket_kpi", "links", "pending"],
    queryFn: () => ticketKPIService.getLinks({ review_status: "pending" }),
    enabled: canReview,
  });

  const {
    data: standby = [],
    isError: standbyFailed,
    refetch: refetchStandby,
  } = useQuery({
    queryKey: ["ticket_kpi", "standby-links", "pending"],
    queryFn: () => ticketKPIService.listStandbyLinks({ review_status: "pending" }),
    enabled: canReview,
  });

  const reviewMutation = useMutation({
    mutationFn: async ({
      link,
      decision,
    }: {
      link: TicketOvertimeLink | TicketStandbyLink;
      decision: "confirmed" | "rejected";
    }) =>
      "standby_log" in link
        ? ticketKPIService.reviewStandbyLink(link.id, decision)
        : ticketKPIService.reviewLink(link.id, decision),
    onSuccess: (link) => {
      queryClient.invalidateQueries({ queryKey: ["ticket_kpi", "links", "pending"] });
      queryClient.invalidateQueries({
        queryKey: ["ticket_kpi", "links", "ticket", link.normalized_ticket],
      });
      queryClient.invalidateQueries({ queryKey: ["ticket_kpi", "overtime-links"] });
      queryClient.invalidateQueries({ queryKey: ["ticket_kpi", "standby-links"] });
    },
    onError: handleApiError,
  });

  const links = [...overtime, ...standby];
  const failed = overtimeFailed || standbyFailed;
  if (!canReview || (links.length === 0 && !failed)) return null;

  return (
    <section className="space-y-2 rounded-md border p-4">
      <h2 className="text-sm font-semibold">Pending KPI ticket matches</h2>
      {failed && (
        <div role="alert" className="flex items-center justify-between gap-3 text-sm">
          <span>Could not load pending ticket matches.</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              void refetchOvertime();
              void refetchStandby();
            }}
          >
            Retry
          </Button>
        </div>
      )}
      <ul className="space-y-2">
        {links.map((link) => {
          const record =
            "standby_log" in link
              ? {
                  kind: "standby",
                  user: link.standby_user,
                  date: link.standby_date,
                  hours: link.standby_hours,
                }
              : {
                  kind: "overtime",
                  user: link.overtime_user,
                  date: link.overtime_date,
                  hours: link.overtime_hours,
                };
          return (
            <li
              key={record.kind + "-" + link.id}
              className="flex items-center justify-between gap-3 text-sm"
            >
              <span>
                <strong>{link.ticket_id}</strong>
                <span className="text-muted-foreground ml-2">
                  {record.kind === "standby" ? "Standby" : "Overtime"} · {record.user} ·{" "}
                  <span className="font-mono tabular-nums">
                    {record.date} · {record.hours}h
                  </span>
                </span>
              </span>
              <span className="flex gap-1">
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={"Confirm " + record.kind + " match " + link.ticket_id}
                  disabled={reviewMutation.isPending}
                  onClick={() => reviewMutation.mutate({ link, decision: "confirmed" })}
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={"Reject " + record.kind + " match " + link.ticket_id}
                  disabled={reviewMutation.isPending}
                  onClick={() => reviewMutation.mutate({ link, decision: "rejected" })}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </Button>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
};
