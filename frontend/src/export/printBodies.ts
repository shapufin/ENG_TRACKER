import { lazy, type ComponentType } from "react";

export type PrintBodyProps = { payload: unknown };
export type PrintBody = { Body: ComponentType<PrintBodyProps>; landscape?: boolean };

// Core bodies load on demand so the chart library stays out of the app's entry bundle.
export const corePrintBodies: Readonly<Record<string, PrintBody>> = {
  "admin-dashboard": { Body: lazy(() => import("./bodies/AdminDashboardPrint")) },
  "hours-log": { Body: lazy(() => import("./bodies/HoursLogPrint")), landscape: true },
  "hr-report": { Body: lazy(() => import("./bodies/HrReportPrint")) },
};

export const pluginPrintBodies: Readonly<
  Record<string, { plugin: string; component: string; landscape?: boolean }>
> = {
  "engagement-report": { plugin: "engagement", component: "EngagementReportPrint" },
  "engagement-visual": { plugin: "engagement", component: "EngagementVisualPrint" },
  "tl-scorecard-report": { plugin: "tl_scorecard", component: "TLScorecardReportPrint" },
  "tl-scorecard-visual": { plugin: "tl_scorecard", component: "TLScorecardVisualPrint" },
  "tl-scorecard-evidence": { plugin: "tl_scorecard", component: "EvidencePackPrint" },
  "meeting-minutes": { plugin: "tl_scorecard", component: "MeetingMinutesPrint" },
  "payroll-run": { plugin: "payroll", component: "PayrollRunPrint" },
  payslip: { plugin: "payroll", component: "PayslipPrint" },
  organigrama: { plugin: "organigrama", component: "OrganigramaPrint", landscape: true },
  "analytics-report": { plugin: "analytics", component: "AnalyticsReportPrint" },
  "performance-year": { plugin: "ticket_kpi", component: "YearPackPrint" },
};
