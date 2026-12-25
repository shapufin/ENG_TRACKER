import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { sharedMinutes } from "@/components/meetings/testMinutes";
import { pluginPrintBodies } from "@/export/printBodies";
import { getPluginComponent } from "@/plugins";
import MeetingMinutesPrint from "./MeetingMinutesPrint";

const payload = {
  subject: "Ana Hoxha",
  period: "2026-12-08",
  viewer: "Lira Kola",
  generated_at: "2026-12-09T10:00:00Z",
};

it("is registered for its print route", () => {
  const { plugin, component } = pluginPrintBodies["meeting-minutes"];
  expect(getPluginComponent(plugin, component)).toBeTruthy();
});

it("prints every part, with the marker the server looks for", () => {
  render(<MeetingMinutesPrint payload={{ ...payload, minutes: sharedMinutes() }} />);
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Meeting Minutes");
  for (const text of ["Ana Hoxha", "Workload & EPR", "Too many <calls>", "Order laptop", "Acme"])
    expect(screen.getAllByText(new RegExp(text)).length).toBeGreaterThan(0);
  expect(screen.queryByText("Escalated")).not.toBeInTheDocument();
  expect(screen.queryByText("Attendance")).not.toBeInTheDocument();
});

it("prints who came and, for the PM or HBPR, what is escalated", () => {
  const minutes = sharedMinutes({
    meeting_type: "team_meeting",
    attendance: [{ name: "Ana Hoxha", role: null, status: "Present" }],
    action_items: [
      { text: "Call client", owner: null, due_date: null, status: "Open", escalate: true },
    ],
  });
  render(<MeetingMinutesPrint payload={{ ...payload, minutes }} />);
  expect(screen.getByText("Attendance")).toBeInTheDocument();
  expect(screen.getByRole("columnheader", { name: "Escalated" })).toBeInTheDocument();
  expect(screen.getByRole("cell", { name: "Yes" })).toBeInTheDocument();
});
