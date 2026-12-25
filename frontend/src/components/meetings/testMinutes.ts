import type { SharedMinutes } from "@/types/meetingMinutes";

/** Minutes as the server gives them, for the tests of the pages that show them. */
export const sharedMinutes = (extra: Partial<SharedMinutes> = {}): SharedMinutes => ({
  meeting_type: "one_on_one",
  date: "2026-12-08",
  header: { employee: "Ana Hoxha", line_manager: "Lira Kola", clients: ["Acme"] },
  summary: [{ label: "Workload pulse", value: "4/5 (5 = too much)" }],
  attendance: [],
  sections: [
    { key: "workload", heading: "Workload & EPR", bullets: ["Too many <calls>", "Second"] },
  ],
  action_items: [
    { text: "Order laptop", owner: "Ana Hoxha", due_date: "2026-12-20", status: "Open" },
  ],
  ...extra,
});
