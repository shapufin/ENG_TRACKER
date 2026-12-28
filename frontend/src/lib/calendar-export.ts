import type { CalendarEvent } from "@/components/calendar/types";
import { csvCell } from "./csvSafe";
import { parseLocalDate } from "./date-format-utils";
import { downloadBlobResponse, downloadCsv } from "./download";
import { addDays, format } from "date-fns";

export const exportToCSV = (events: CalendarEvent[], filename: string = "calendar-events") => {
  const headers = [
    "Title",
    "Start Date",
    "End Date",
    "Type",
    "Status",
    "User Name",
    "Days",
    "Hours",
    "Description",
  ];

  const rows = events.map((event) => [
    event.title || "",
    event.start,
    event.end,
    event.type,
    event.status,
    event.userName || "",
    event.days || "",
    event.hours || "",
    event.description || "",
  ]);

  const csvContent = [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\n");

  downloadCsv(`${filename}.csv`, csvContent);
};

/** RFC 5545 text: an unescaped line break would start a new property. */
const icsText = (text: string) =>
  text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

const icsDay = (day: string, plusDays = 0) =>
  format(addDays(parseLocalDate(day.slice(0, 10)), plusDays), "yyyyMMdd");

const ICS_STATUS: Record<CalendarEvent["status"], string> = {
  pending: "TENTATIVE",
  approved: "CONFIRMED",
  rejected: "CANCELLED",
};

export const exportToICal = (events: CalendarEvent[], filename: string = "calendar-events") => {
  const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, "");
  const icsContent = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Engineering Tracker//Calendar Export//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    ...events.map((event) =>
      [
        "BEGIN:VEVENT",
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${icsDay(event.start)}`,
        `DTEND;VALUE=DATE:${icsDay(event.end, 1)}`, // Exclusive, so the last day is the day before it.
        `SUMMARY:${icsText(event.title)}`,
        `DESCRIPTION:${icsText(event.description || "")}`,
        `UID:${event.id}@engineering-tracker`,
        `STATUS:${ICS_STATUS[event.status]}`,
        "END:VEVENT",
      ].join("\r\n")
    ),
    "END:VCALENDAR",
  ].join("\r\n");

  const blob = new Blob([icsContent], { type: "text/calendar;charset=utf-8;" });
  downloadBlobResponse(blob, `${filename}.ics`);
};
