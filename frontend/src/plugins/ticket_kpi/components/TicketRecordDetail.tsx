import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { StatusBadge, type StatusVariant } from "@/components/ui/StatusBadge";
import { toneSurfaceClass } from "@/components/ui/tone";
import { ticketKPIService } from "../services/ticketKPIService";
import type { TicketOvertimeLink, TicketRecord, TicketStandbyLink } from "../types/ticketKPI";
import { formatBusinessDuration } from "../utils/formatBusinessDuration";

const reasonLabels: Record<TicketRecord["standby_reasons"][number], string> = {
  holiday: "Holiday",
  after_hours: "After hours",
};

const reviewVariants: Record<TicketOvertimeLink["review_status"], StatusVariant> = {
  confirmed: "approved",
  pending: "pending",
  rejected: "rejected",
};

function DetailField({
  label,
  value,
  numeric = false,
}: {
  label: string;
  value: unknown;
  numeric?: boolean;
}) {
  const text =
    typeof value === "object" && value !== null ? JSON.stringify(value) : String(value ?? "");
  return (
    <div className="min-w-0">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd
        className={
          numeric ? "font-mono break-words tabular-nums" : "break-words whitespace-pre-wrap"
        }
      >
        {text || "—"}
      </dd>
    </div>
  );
}

function LinkedLogs({
  name,
  result,
}: {
  name: "Overtime" | "Standby";
  result: PromiseSettledResult<TicketOvertimeLink[] | TicketStandbyLink[]> | undefined;
}) {
  return (
    <section className="space-y-2">
      <h4 className="text-sm font-semibold">Linked {name.toLowerCase()} records</h4>
      {!result ? (
        <p className="text-muted-foreground text-sm">Loading links…</p>
      ) : result.status === "rejected" ? (
        <p className="text-muted-foreground text-sm">These links are unavailable.</p>
      ) : result.value.length === 0 ? (
        <p className="text-muted-foreground text-sm">No linked records.</p>
      ) : (
        <ul className="divide-border divide-y">
          {result.value.map((link) => {
            const record =
              "overtime_log" in link
                ? {
                    id: link.overtime_log,
                    date: link.overtime_date,
                    hours: link.overtime_hours,
                    user: link.overtime_user,
                    clients: link.overtime_client_name,
                  }
                : {
                    id: link.standby_log,
                    date: link.standby_date,
                    hours: link.standby_hours,
                    user: link.standby_user,
                    clients: link.standby_clients.map((client) => client.name).join(", "),
                  };
            return (
              <li
                key={link.id}
                className="flex flex-wrap items-start justify-between gap-2 py-2 text-sm"
              >
                <div className="min-w-0 break-words">
                  <p className="font-mono tabular-nums">
                    #{record.id} · {record.date} · {record.hours}h
                  </p>
                  <p className="text-muted-foreground">
                    {[record.user, record.clients].filter(Boolean).join(" · ")}
                  </p>
                  {link.note && <p>{link.note}</p>}
                </div>
                <StatusBadge
                  variant={reviewVariants[link.review_status]}
                  label={link.review_status === "confirmed" ? "Confirmed" : undefined}
                  isCompact
                />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const renderDate = (date: string | null) => {
  if (!date) return null;
  const parsed = new Date(date);
  return Number.isNaN(parsed.getTime()) ? "—" : parsed.toLocaleString();
};

export function TicketRecordDetail({
  ticket,
  onClose,
  trigger,
}: {
  ticket: TicketRecord;
  onClose: () => void;
  trigger: HTMLButtonElement;
}) {
  const { data, isError } = useQuery({
    queryKey: ["ticket_kpi", "links", "ticket", ticket.id],
    queryFn: ({ signal }) => ticketKPIService.getLinksForTicket(ticket.id, signal),
  });
  const overtimeResult = isError
    ? ({ status: "rejected", reason: new Error("Failed to load") } as const)
    : data?.[0];
  const standbyResult = isError
    ? ({ status: "rejected", reason: new Error("Failed to load") } as const)
    : data?.[1];
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        size="lg"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          trigger.focus();
        }}
      >
        <DialogHeader className="pr-12">
          <DialogTitle className="font-mono break-words tabular-nums">
            Ticket {ticket.ticket_id || ticket.id}
          </DialogTitle>
          <DialogDescription className="break-words">
            {ticket.title || "Ticket details and linked records"}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-5">
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
            <DetailField label="Status" value={ticket.status} />
            <DetailField label="Priority" value={ticket.priority} />
            <DetailField label="Category" value={ticket.category} />
            <DetailField label="Assignee" value={ticket.assignee} />
            <DetailField label="Requester" value={ticket.requester} />
            <DetailField label="Opened" value={renderDate(ticket.opened_at)} numeric />
            <DetailField label="Created" value={renderDate(ticket.created_at)} numeric />
            <DetailField label="Resolved" value={renderDate(ticket.resolved_at)} numeric />
            <DetailField
              label="Resolution time"
              value={
                ticket.time_to_resolution_hours == null
                  ? null
                  : ticket.time_to_resolution_hours + "h"
              }
              numeric
            />
            <DetailField
              label="Business duration"
              value={formatBusinessDuration(ticket.business_duration_seconds)}
              numeric
            />
            <DetailField
              label="SLA"
              value={
                ticket.sla_breached == null ? null : ticket.sla_breached ? "Breached" : "Within SLA"
              }
            />
          </dl>
          {ticket.standby_tagged && (
            <div className="flex flex-wrap gap-2" aria-label="Standby reasons">
              <Badge variant="outline" className={toneSurfaceClass.warning}>
                Standby
              </Badge>
              {ticket.standby_reasons?.map((reason) => (
                <Badge key={reason} variant="outline" className={toneSurfaceClass.info}>
                  {reasonLabels[reason] ?? reason}
                </Badge>
              ))}
            </div>
          )}
          <LinkedLogs name="Overtime" result={overtimeResult} />
          <LinkedLogs name="Standby" result={standbyResult} />
          {Object.keys(ticket.raw_data ?? {}).length > 0 && (
            <section>
              <h4 className="mb-2 text-sm font-semibold">Imported fields</h4>
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                {Object.entries(ticket.raw_data).map(([field, value]) => (
                  <DetailField key={field} label={field} value={value} />
                ))}
              </dl>
            </section>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
