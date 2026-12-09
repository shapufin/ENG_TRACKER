export const OUR_FIELDS = [
  { key: "ticket_id", label: "Ticket ID", required: true },
  { key: "title", label: "Title", required: true },
  { key: "status", label: "Status", required: true },
  { key: "created_at", label: "Created At", required: true },
  { key: "resolved_at", label: "Resolved At", required: false },
  { key: "assignee", label: "Assignee", required: false },
  { key: "requester", label: "Requester", required: false },
  { key: "priority", label: "Priority", required: false },
  { key: "category", label: "Category", required: false },
  { key: "ticket_type", label: "Ticket Type", required: false },
  { key: "business_duration", label: "Business duration (seconds)", required: false },
  { key: "sla_breached", label: "SLA breached (column)", required: false },
];
