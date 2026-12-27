import React, { Suspense } from "react";
import { useRoutes, Navigate } from "react-router-dom";
import { ReportErrorBoundary } from "@/export/ReportErrorBoundary";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { SuperuserRoute } from "@/components/auth/SuperuserRoute";
import { CRUserGuard } from "@/components/auth/CRUserGuard";
import { HbprRestrictedRoute } from "@/components/auth/HbprRestrictedRoute";
import { PMRoute } from "@/components/auth/PMRoute";
import { HomeRedirect } from "@/components/routing/HomeRedirect";
import { AppShell } from "@/components/layout/AppShell";
import { AdminShell } from "@/components/layout/AdminShell";
import { LoginPage } from "@/pages/LoginPage";
import { PhoneApprovePage } from "@/pages/PhoneApprovePage";
// Lazy so the login page does not download recharts (the dashboard's charts).
const DashboardPage = React.lazy(() =>
  import("@/pages/dashboard/DashboardPage").then((m) => ({ default: m.DashboardPage }))
);
const OvertimePage = React.lazy(() =>
  import("@/pages/overtime/OvertimePage").then((m) => ({ default: m.OvertimePage }))
);
const StandbyPage = React.lazy(() =>
  import("@/pages/standby/StandbyPage").then((m) => ({ default: m.StandbyPage }))
);
const LeavePage = React.lazy(() =>
  import("@/pages/leave_management/LeavePage").then((m) => ({ default: m.LeavePage }))
);
const CalendarPage = React.lazy(() => import("@/pages/calendar/CalendarPage"));
const AdminDashboardPage = React.lazy(() =>
  import("@/pages/admin/AdminDashboardPage").then((m) => ({ default: m.AdminDashboardPage }))
);
const UsersPage = React.lazy(() =>
  import("@/pages/admin/UsersPage").then((m) => ({ default: m.UsersPage }))
);
const TeamsPage = React.lazy(() =>
  import("@/pages/admin/TeamsPage").then((m) => ({ default: m.TeamsPage }))
);
const TechsPage = React.lazy(() =>
  import("@/pages/admin/TechsPage").then((m) => ({ default: m.TechsPage }))
);
const ClientsPage = React.lazy(() =>
  import("@/pages/admin/ClientsPage").then((m) => ({ default: m.ClientsPage }))
);
const DataCheckPage = React.lazy(() =>
  import("@/pages/admin/DataCheckPage").then((m) => ({ default: m.DataCheckPage }))
);
const HbprAssignmentsPage = React.lazy(() =>
  import("@/pages/admin/HbprAssignmentsPage").then((m) => ({
    default: m.HbprAssignmentsPage,
  }))
);
const PmAssignmentsPage = React.lazy(() =>
  import("@/pages/admin/PmAssignmentsPage").then((m) => ({ default: m.PmAssignmentsPage }))
);
const PmLineManagersPage = React.lazy(() =>
  import("@/pages/pm/PmLineManagersPage").then((m) => ({ default: m.PmLineManagersPage }))
);
const PmLineManagerDetailPage = React.lazy(() =>
  import("@/pages/pm/PmLineManagerDetailPage").then((m) => ({ default: m.PmLineManagerDetailPage }))
);
const PmTeamAvailabilityPage = React.lazy(() =>
  import("@/pages/pm/PmTeamAvailabilityPage").then((m) => ({ default: m.PmTeamAvailabilityPage }))
);
const PmLeaveQueuePage = React.lazy(() =>
  import("@/pages/pm/PmLeaveQueuePage").then((m) => ({ default: m.PmLeaveQueuePage }))
);
const PmMeetingsPage = React.lazy(() =>
  import("@/pages/pm/PmMeetingsPage").then((m) => ({ default: m.PmMeetingsPage }))
);
const PmScorecardPage = React.lazy(() =>
  import("@/pages/pm/PmScorecardPage").then((m) => ({ default: m.PmScorecardPage }))
);
const ResourceAccessPage = React.lazy(() =>
  import("@/pages/admin/ResourceAccessPage").then((m) => ({ default: m.ResourceAccessPage }))
);
const ResourceAccessGroupPage = React.lazy(() =>
  import("@/pages/admin/ResourceAccessGroupPage").then((m) => ({
    default: m.ResourceAccessGroupPage,
  }))
);
const CalendarManagementPage = React.lazy(() =>
  import("@/pages/admin/CalendarManagementPage").then((m) => ({
    default: m.CalendarManagementPage,
  }))
);
const ReportsPage = React.lazy(() =>
  import("@/pages/admin/ReportsPage").then((m) => ({ default: m.ReportsPage }))
);
const OvertimeLogsPage = React.lazy(() => import("@/pages/admin/OvertimeLogsPage"));
const StandbyLogsPage = React.lazy(() => import("@/pages/admin/StandbyLogsPage"));
const LeaveRequestsPage = React.lazy(() =>
  import("@/pages/admin/LeaveRequestsPage").then((m) => ({ default: m.LeaveRequestsPage }))
);
const HRReportsPage = React.lazy(() =>
  import("@/pages/hr/HRReportsPage").then((m) => ({ default: m.HRReportsPage }))
);
const HRTeamLeaderAssignmentPage = React.lazy(
  () => import("@/pages/hr/HRTeamLeaderAssignmentPage")
);
const HRCalendarsPage = React.lazy(() => import("@/pages/hr/HRCalendarsPage"));
const LeaveBalancesPage = React.lazy(() =>
  import("@/pages/admin/LeaveBalancesPage").then((m) => ({ default: m.LeaveBalancesPage }))
);
const GlobalSettingsPage = React.lazy(() =>
  import("@/pages/admin/GlobalSettingsPage").then((m) => ({ default: m.GlobalSettingsPage }))
);
const SettingsPage = React.lazy(() =>
  import("@/pages/settings/SettingsPage").then((m) => ({ default: m.SettingsPage }))
);
const TeamManagementPage = React.lazy(() => import("@/pages/team/TeamManagementPage"));
const TLApprovalDashboard = React.lazy(() => import("@/pages/team/TLApprovalDashboard"));
import { HRRoute } from "@/components/auth/HRRoute";
import { HoursRoute } from "@/components/auth/HoursRoute";
import { HrRestrictedRoute } from "@/components/auth/HrRestrictedRoute";
import { TLRoute } from "@/components/auth/TLRoute";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { PageLoader } from "@/components/ui/PageLoader";
import { usePlugins } from "@/context/PluginContext";
import { getPluginComponent } from "@/plugins";
const PluginManagementPage = React.lazy(() =>
  import("@/pages/admin/PluginManagementPage").then((m) => ({ default: m.PluginManagementPage }))
);
const ExportRoute = React.lazy(() =>
  import("@/export/ExportRoute").then((m) => ({ default: m.ExportRoute }))
);

export const EXPORT_ROUTE_PATH = "/export/:route";

// Called outside the session providers and MaintenanceGate.
export function PublicExportRoutes() {
  return useRoutes([
    {
      path: EXPORT_ROUTE_PATH,
      element: (
        <ReportErrorBoundary>
          <Suspense fallback={null}>
            <ExportRoute />
          </Suspense>
        </ReportErrorBoundary>
      ),
    },
  ]);
}

const withSuspense = (element: React.ReactNode) => (
  <ErrorBoundary>
    <Suspense fallback={<PageLoader />}>{element}</Suspense>
  </ErrorBoundary>
);

const usePluginRouteObjects = (layout: "app" | "admin" | "hr") => {
  const { activePlugins } = usePlugins();
  return activePlugins.flatMap((plugin) =>
    plugin.routes
      .filter((route) => route.layout === layout)
      .map((route) => {
        const Component = getPluginComponent(plugin.name, route.component);
        if (!Component) return null;
        const page = { path: route.path, element: withSuspense(<Component />) };
        return route.hr_only_hidden ? { element: <HrRestrictedRoute />, children: [page] } : page;
      })
      .filter((route): route is NonNullable<typeof route> => route !== null)
  );
};

export const AppRoutes: React.FC = () => {
  const { isLoading: pluginsLoading } = usePlugins();
  const appPluginRoutes = usePluginRouteObjects("app");
  const adminPluginRoutes = usePluginRouteObjects("admin");
  const hrPluginRoutes = usePluginRouteObjects("hr");

  // While plugin routes are loading, use a catch-all that shows a loader
  // instead of redirecting to /dashboard. Without this, a hard refresh on a
  // plugin route (e.g. /ticket-kpi/dashboard) hits the catch-all "*" →
  // Navigate to /dashboard before plugins are registered.
  const catchAll = pluginsLoading
    ? { path: "*", element: <PageLoader /> }
    : { path: "*", element: <HomeRedirect /> };

  return useRoutes([
    { path: "/login", element: <LoginPage /> },
    // Public on purpose: the phone approves with its passkey, not a session (item 90).
    { path: "/phone-approve/:requestId", element: <PhoneApprovePage /> },
    { path: "/", element: <HomeRedirect /> },
    { path: "/admin-dashboard/*", element: <Navigate to="/admin" replace /> },
    {
      element: <ProtectedRoute />,
      children: [
        {
          element: <AppShell />,
          children: [
            {
              element: <CRUserGuard />,
              children: [
                { path: "/dashboard", element: withSuspense(<DashboardPage />) },
                {
                  element: <HoursRoute />,
                  children: [
                    { path: "/overtime", element: withSuspense(<OvertimePage />) },
                    { path: "/standby", element: withSuspense(<StandbyPage />) },
                  ],
                },
                {
                  element: <HbprRestrictedRoute />,
                  children: [
                    {
                      element: <HrRestrictedRoute />,
                      children: [
                        { path: "/leave-management", element: withSuspense(<LeavePage />) },
                        { path: "/calendar", element: withSuspense(<CalendarPage />) },
                      ],
                    },
                  ],
                },
                { path: "/team", element: withSuspense(<TeamManagementPage />) },
                {
                  element: <TLRoute />,
                  children: [
                    {
                      path: "/team/approvals",
                      element: withSuspense(<TLApprovalDashboard />),
                    },
                  ],
                },
                {
                  element: <PMRoute />,
                  children: [
                    {
                      path: "/pm/line-managers",
                      element: withSuspense(<PmLineManagersPage />),
                    },
                    {
                      path: "/pm/line-managers/:managerId",
                      element: withSuspense(<PmLineManagerDetailPage />),
                    },
                    {
                      path: "/pm/meetings",
                      element: withSuspense(<PmMeetingsPage />),
                    },
                    {
                      path: "/pm/team-availability",
                      element: withSuspense(<PmTeamAvailabilityPage />),
                    },
                    {
                      path: "/pm/leave",
                      element: withSuspense(<PmLeaveQueuePage />),
                    },
                    {
                      path: "/pm/scorecard",
                      element: withSuspense(<PmScorecardPage />),
                    },
                  ],
                },
                {
                  element: <HRRoute />,
                  children: [
                    { path: "/hr/reports", element: withSuspense(<HRReportsPage />) },
                    {
                      path: "/hr/team-leaders",
                      element: withSuspense(<HRTeamLeaderAssignmentPage />),
                    },
                    { path: "/hr/leave-requests", element: withSuspense(<LeaveRequestsPage />) },
                    {
                      path: "/hr/calendars",
                      element: withSuspense(<HRCalendarsPage />),
                    },
                    ...hrPluginRoutes,
                  ],
                },
              ],
            },
            { path: "/settings", element: withSuspense(<SettingsPage />) },
            ...appPluginRoutes,
          ],
        },
        {
          element: <SuperuserRoute />,
          children: [
            {
              element: <AdminShell />,
              children: [
                { path: "/admin", element: withSuspense(<AdminDashboardPage />) },
                { path: "/admin/users", element: withSuspense(<UsersPage />) },
                { path: "/admin/teams", element: withSuspense(<TeamsPage />) },
                { path: "/admin/techs", element: withSuspense(<TechsPage />) },
                { path: "/admin/clients", element: withSuspense(<ClientsPage />) },
                { path: "/admin/data-check", element: withSuspense(<DataCheckPage />) },
                {
                  path: "/admin/hbpr-assignments",
                  element: withSuspense(<HbprAssignmentsPage />),
                },
                {
                  path: "/admin/pm-assignments",
                  element: withSuspense(<PmAssignmentsPage />),
                },
                {
                  path: "/admin/resource-access",
                  element: withSuspense(<ResourceAccessPage />),
                },
                {
                  path: "/admin/resource-access/groups/:groupId",
                  element: withSuspense(<ResourceAccessGroupPage />),
                },
                { path: "/admin/reports", element: withSuspense(<ReportsPage />) },
                {
                  path: "/admin/calendars",
                  element: withSuspense(<CalendarManagementPage />),
                },
                {
                  path: "/admin/holidays",
                  element: <Navigate to="/admin/calendars?tab=holidays" replace />,
                },
                {
                  path: "/admin/leave-balances",
                  element: withSuspense(<LeaveBalancesPage />),
                },
                {
                  path: "/admin/global-settings",
                  element: withSuspense(<GlobalSettingsPage />),
                },
                { path: "/admin/overtime-logs", element: withSuspense(<OvertimeLogsPage />) },
                { path: "/admin/standby-logs", element: withSuspense(<StandbyLogsPage />) },
                { path: "/admin/leave-requests", element: withSuspense(<LeaveRequestsPage />) },
                { path: "/admin/plugins", element: withSuspense(<PluginManagementPage />) },
                ...adminPluginRoutes,
              ],
            },
          ],
        },
      ],
    },
    catchAll,
  ]);
};
