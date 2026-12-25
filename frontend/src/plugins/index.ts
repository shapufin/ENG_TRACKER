import React, { lazy } from "react";

const ScorecardWorkspace = lazy(() =>
  import("./tlScorecardRoute").then((m) => ({ default: m.TLScorecardRoute }))
);

// This file serves as a registry for all frontend plugin components.
// When a plugin is implemented, its components should be registered here.

const PLUGIN_COMPONENTS: Partial<
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  Record<string, Partial<Record<string, React.LazyExoticComponent<any>>>>
> = {
  notifications: {
    NotificationBell: lazy(() => import("./notifications/components/NotificationBell")),
    NotificationsPage: lazy(() =>
      import("./notifications/pages/NotificationsPage").then((m) => ({
        default: m.NotificationsPage,
      }))
    ),
    NotificationSettingsAdminPage: lazy(() =>
      import("./notifications/pages/NotificationSettingsAdminPage").then((m) => ({
        default: m.NotificationSettingsAdminPage,
      }))
    ),
    NotificationSettingsAdminSidebarItem: lazy(
      () => import("./notifications/components/NotificationSettingsAdminSidebarItem")
    ),
  },
  analytics: {
    AnalyticsReportPrint: lazy(() => import("./analytics/export/AnalyticsReportPrint")),
    AnalyticsPage: lazy(() =>
      import("@/pages/analytics/AnalyticsPage").then((m) => ({ default: m.AnalyticsPage }))
    ),
    AnalyticsSidebarItem: lazy(() => import("./analytics/components/AnalyticsSidebarItem")),
    AnalyticsAdminSidebarItem: lazy(
      () => import("./analytics/components/AnalyticsAdminSidebarItem")
    ),
  },
  audit_log: {
    AuditLogPage: lazy(() =>
      import("@/pages/admin/AuditLogsEnhancedPage").then((m) => ({
        default: m.AuditLogsEnhancedPage,
      }))
    ),
    AuditLogSidebarItem: lazy(() => import("./audit_log/components/AuditLogSidebarItem")),
  },
  ticket_kpi: {
    YearPackPrint: lazy(() => import("./ticket_kpi/export/YearPackPrint")),
    TicketUploadPage: lazy(() =>
      import("./ticket_kpi/pages/TicketUploadPage").then((m) => ({ default: m.TicketUploadPage }))
    ),
    TicketKPIDashboardPage: lazy(() =>
      import("./ticket_kpi/pages/TicketKPIDashboardPage").then((m) => ({
        default: m.TicketKPIDashboardPage,
      }))
    ),
    TicketKPITeamPage: lazy(() =>
      import("./ticket_kpi/pages/TicketKPITeamPage").then((m) => ({ default: m.TicketKPITeamPage }))
    ),
    TicketKPITeamManagementPage: lazy(() =>
      import("./ticket_kpi/pages/TicketKPITeamManagementPage").then((m) => ({
        default: m.TicketKPITeamManagementPage,
      }))
    ),
    TicketKPIAdminPage: lazy(() =>
      import("./ticket_kpi/pages/TicketKPIAdminPage").then((m) => ({
        default: m.TicketKPIAdminPage,
      }))
    ),
    TicketLinkSection: lazy(() =>
      import("./ticket_kpi/components/links/TicketLinkSection").then((m) => ({
        default: m.TicketLinkSection,
      }))
    ),
    AutoMatchReview: lazy(() =>
      import("./ticket_kpi/components/links/AutoMatchReview").then((m) => ({
        default: m.AutoMatchReview,
      }))
    ),
  },
  data_import: {
    DataImportPage: lazy(() =>
      import("./data_import/pages/DataImportPage").then((m) => ({ default: m.DataImportPage }))
    ),
    // Consumed by core admin pages through PluginImportButton, never imported
    // directly, so removing the plugin cannot break their build.
    ImportPageButton: lazy(() =>
      import("./data_import/components/ImportPageButton").then((m) => ({
        default: m.ImportPageButton,
      }))
    ),
  },
  control_room: {
    ControlRoomDashboardPage: lazy(() =>
      import("./control_room/pages/ControlRoomDashboardPage").then((m) => ({
        default: m.ControlRoomDashboardPage,
      }))
    ),
    ControlRoomAccessPage: lazy(() =>
      import("./control_room/pages/ControlRoomAccessPage").then((m) => ({
        default: m.ControlRoomAccessPage,
      }))
    ),
    ControlRoomSidebarItem: lazy(() => import("./control_room/components/ControlRoomSidebarItem")),
    ControlRoomAdminSidebarItem: lazy(
      () => import("./control_room/components/ControlRoomAdminSidebarItem")
    ),
    // Consumed by core admin/settings pages through the Plugin* wrapper
    // components in frontend/src/components/admin and
    // frontend/src/pages/settings/components, never imported directly, so
    // removing the plugin cannot break their build.
    CRBulkCommandDrawer: lazy(() =>
      import("./control_room/components/CRBulkCommandDrawer").then((m) => ({
        default: m.CRBulkCommandDrawer,
      }))
    ),
    CreateCRUserDialog: lazy(() =>
      import("./control_room/components/CreateCRUserDialog").then((m) => ({
        default: m.CreateCRUserDialog,
      }))
    ),
    GrantControlRoomAccessDialog: lazy(() =>
      import("./control_room/components/GrantControlRoomAccessDialog").then((m) => ({
        default: m.GrantControlRoomAccessDialog,
      }))
    ),
    EditCRUserDialog: lazy(() =>
      import("./control_room/components/EditCRUserDialog").then((m) => ({
        default: m.EditCRUserDialog,
      }))
    ),
    CRScopeCard: lazy(() =>
      import("./control_room/components/CRScopeCard").then((m) => ({
        default: m.CRScopeCard,
      }))
    ),
  },
  payroll: {
    PayrollRunPrint: lazy(() => import("./payroll/export/PayrollRunPrint")),
    PayslipPrint: lazy(() => import("./payroll/export/PayslipPrint")),
    PayrollRunsPage: lazy(() =>
      import("./payroll/pages/PayrollRunsPage").then((m) => ({ default: m.PayrollRunsPage }))
    ),
    PayrollRunDetailPage: lazy(() =>
      import("./payroll/pages/PayrollRunDetailPage").then((m) => ({
        default: m.PayrollRunDetailPage,
      }))
    ),
    PayrollWagesPage: lazy(() =>
      import("./payroll/pages/PayrollWagesPage").then((m) => ({ default: m.PayrollWagesPage }))
    ),
    PayrollCalendarPage: lazy(() =>
      import("./payroll/pages/PayrollCalendarPage").then((m) => ({
        default: m.PayrollCalendarPage,
      }))
    ),
    PayrollSettingsPage: lazy(() =>
      import("./payroll/pages/PayrollSettingsPage").then((m) => ({
        default: m.PayrollSettingsPage,
      }))
    ),
  },
  organigrama: {
    OrganigramaPrint: lazy(() => import("./organigrama/export/OrganigramaPrint")),
    OrganigramaPage: lazy(() =>
      import("./organigrama/pages/OrganigramaPage").then((m) => ({ default: m.OrganigramaPage }))
    ),
    OrganigramaAdminPage: lazy(() =>
      import("./organigrama/pages/OrganigramaAdminPage").then((m) => ({
        default: m.OrganigramaAdminPage,
      }))
    ),
    OrganigramaBuilderPage: lazy(() =>
      import("./organigrama/pages/OrganigramaBuilderPage").then((m) => ({
        default: m.OrganigramaBuilderPage,
      }))
    ),
    OrganigramaPublishPage: lazy(() =>
      import("./organigrama/pages/OrganigramaPublishPage").then((m) => ({
        default: m.OrganigramaPublishPage,
      }))
    ),
    OrganigramaSidebarItem: lazy(() => import("./organigrama/components/OrganigramaSidebarItem")),
  },
  skills: {
    MySkillsPage: lazy(() =>
      import("./skills/pages/MySkillsPage").then((m) => ({ default: m.MySkillsPage }))
    ),
    SkillsTeamPage: lazy(() =>
      import("./skills/pages/SkillsTeamPage").then((m) => ({ default: m.SkillsTeamPage }))
    ),
    SkillsCatalogPage: lazy(() =>
      import("./skills/pages/SkillsCatalogPage").then((m) => ({
        default: m.SkillsCatalogPage,
      }))
    ),
    SkillsHistoryPage: lazy(() =>
      import("./skills/pages/SkillsHistoryPage").then((m) => ({
        default: m.SkillsHistoryPage,
      }))
    ),
    SkillsLevelSettingsPage: lazy(() =>
      import("./skills/pages/SkillsLevelSettingsPage").then((m) => ({
        default: m.SkillsLevelSettingsPage,
      }))
    ),
    SkillsSidebarItem: lazy(() => import("./skills/components/SkillsSidebarItem")),
    ScorecardSkillsPanel: lazy(() =>
      import("./skills/components/ScorecardSkillsPanel").then((m) => ({
        default: m.ScorecardSkillsPanel,
      }))
    ),
    ProgressionCard: lazy(() =>
      import("./skills/components/ProgressionCard").then((m) => ({ default: m.ProgressionCard }))
    ),
  },
  site_backup: {
    BackupRestorePage: lazy(() =>
      import("./site_backup/pages/BackupRestorePage").then((m) => ({
        default: m.BackupRestorePage,
      }))
    ),
    BackupSidebarItem: lazy(() => import("./site_backup/components/BackupSidebarItem")),
  },
  engagement: {
    EngagementReportPrint: lazy(() => import("./engagement/export/EngagementReportPrint")),
    EngagementVisualPrint: lazy(() => import("./engagement/export/EngagementVisualPrint")),
    EngagementMetricsPage: lazy(() =>
      import("./engagement/pages/EngagementMetricsPage").then((m) => ({
        default: m.EngagementMetricsPage,
      }))
    ),
    EngagementSidebarLink: lazy(() => import("./engagement/components/EngagementSidebarLink")),
    EngagementVisualizationPage: lazy(() =>
      import("./engagement/pages/EngagementVisualizationPage").then((m) => ({
        default: m.EngagementVisualizationPage,
      }))
    ),
  },
  onboarding: {
    OnboardingPage: lazy(() =>
      import("./onboarding/pages/OnboardingPage").then((m) => ({ default: m.OnboardingPage }))
    ),
    OnboardingSidebarLink: lazy(() => import("./onboarding/components/OnboardingSidebarLink")),
    ClientOnboardingLifecycle: lazy(
      () => import("./onboarding/components/ClientOnboardingLifecycle")
    ),
    DocumentEditorPage: lazy(() =>
      import("./onboarding/pages/DocumentEditorPage").then((m) => ({
        default: m.DocumentEditorPage,
      }))
    ),
  },
  year_close: {
    ArchivesPage: lazy(() =>
      import("./year_close/pages/ArchivesPage").then((m) => ({
        default: m.ArchivesPage,
      }))
    ),
    ArchivesSidebarItem: lazy(() => import("./year_close/components/ArchivesSidebarItem")),
  },
  tl_scorecard: {
    TLScorecardReportPrint: lazy(() => import("./tl_scorecard/export/TLScorecardReportPrint")),
    TLScorecardVisualPrint: lazy(() => import("./tl_scorecard/export/TLScorecardVisualPrint")),
    MeetingMinutesPrint: lazy(() => import("./tl_scorecard/export/MeetingMinutesPrint")),
    EvidencePackPrint: lazy(() => import("./tl_scorecard/export/EvidencePackPrint")),
    TLScorecardPage: ScorecardWorkspace,
    TLScorecardVisualizationPage: ScorecardWorkspace,
    LiveMeetingPage: lazy(() =>
      import("./tl_scorecard/pages/LiveMeetingPage").then((m) => ({ default: m.LiveMeetingPage }))
    ),
    MeetingTemplatesPage: lazy(() =>
      import("./tl_scorecard/pages/MeetingTemplatesPage").then((m) => ({
        default: m.MeetingTemplatesPage,
      }))
    ),
    MeetingTemplatesSidebarItem: lazy(
      () => import("./tl_scorecard/components/MeetingTemplatesSidebarItem")
    ),
    TLScorecardSidebarLink: lazy(() => import("./tl_scorecard/components/TLScorecardSidebarLink")),
    MyRecordsPage: lazy(() =>
      import("./tl_scorecard/pages/MyRecordsPage").then((m) => ({ default: m.MyRecordsPage }))
    ),
    MyRecordsSidebarLink: lazy(() => import("./tl_scorecard/components/MyRecordsSidebarLink")),
    HbprWorkspacePage: lazy(() =>
      import("./tl_scorecard/pages/HbprWorkspacePage").then((m) => ({
        default: m.HbprWorkspacePage,
      }))
    ),
    HbprSidebarLink: lazy(() => import("./tl_scorecard/components/HbprSidebarLink")),
  },
};

export const getPluginComponent = (pluginName: string, componentName: string) => {
  return PLUGIN_COMPONENTS[pluginName]?.[componentName] || null;
};
