import { useMemo } from "react";
import {
  LayoutDashboard,
  Users,
  Building2,
  Cpu,
  Briefcase,
  Handshake,
  ListChecks,
  Network,
  KeyRound,
  BarChart3,
  CalendarDays,
  Clock,
  Moon,
  Sun,
  Settings2,
  Globe,
  Ticket,
  Upload,
  Wallet,
  Receipt,
  Award,
} from "lucide-react";

export interface AdminNavItem {
  path: string;
  label: string;
  icon: React.ElementType;
  group: string;
  exact?: boolean;
  adminOnly?: boolean;
  /** Restricted to full admins (hidden from CR-only admins). */
  fullAdminOnly?: boolean;
  /** Plugin name this item depends on. When set, the item is only shown
   *  if that plugin is in the active plugins list. Prevents dead links to
   *  plugin routes that don't exist when the plugin is disabled. */
  pluginName?: string;
  /** Elevated roles allowed to see this item. */
  roles?: ("admin" | "superuser" | "hr")[];
}

export const allAdminNavItems: AdminNavItem[] = [
  // Overview (Executive metrics & reporting)
  {
    path: "/admin",
    label: "Dashboard",
    icon: LayoutDashboard,
    group: "Overview",
    exact: true,
    fullAdminOnly: true,
  },
  {
    path: "/admin/reports",
    label: "Reports",
    icon: BarChart3,
    group: "Overview",
    fullAdminOnly: true,
  },

  // People (Workforce directory & organizational units)
  { path: "/admin/users", label: "Users", icon: Users, group: "People" },
  { path: "/admin/teams", label: "Teams", icon: Building2, group: "People", fullAdminOnly: true },
  { path: "/admin/techs", label: "Tech", icon: Cpu, group: "People", fullAdminOnly: true },
  {
    path: "/admin/clients",
    label: "Clients",
    icon: Briefcase,
    group: "People",
    fullAdminOnly: true,
  },
  {
    path: "/admin/data-check",
    label: "Data check",
    icon: ListChecks,
    group: "People",
    fullAdminOnly: true,
  },
  {
    path: "/admin/hbpr-assignments",
    label: "HBPR Assignments",
    icon: Handshake,
    group: "People",
    fullAdminOnly: true,
  },
  {
    path: "/admin/pm-assignments",
    label: "PM Assignments",
    icon: Network,
    group: "People",
    fullAdminOnly: true,
  },

  // Operations (Time & attendance tracking)
  {
    path: "/admin/leave-requests",
    label: "Leave Requests",
    icon: Sun,
    group: "Operations",
    adminOnly: true,
    fullAdminOnly: true,
  },
  {
    path: "/admin/leave-balances",
    label: "Leave Balances",
    icon: CalendarDays,
    group: "Operations",
    adminOnly: true,
    fullAdminOnly: true,
  },
  {
    path: "/admin/overtime-logs",
    label: "Overtime Logs",
    icon: Clock,
    group: "Operations",
    fullAdminOnly: true,
  },
  {
    path: "/admin/standby-logs",
    label: "Standby Logs",
    icon: Moon,
    group: "Operations",
    fullAdminOnly: true,
  },
  {
    path: "/admin/calendars",
    label: "Calendar Groups",
    icon: CalendarDays,
    group: "Operations",
    fullAdminOnly: true,
  },

  // Payroll (Wages & payroll cycles)
  {
    path: "/admin/payroll/wages",
    label: "Wages",
    icon: Wallet,
    group: "Payroll",
    fullAdminOnly: true,
    pluginName: "payroll",
  },
  {
    path: "/admin/payroll/runs",
    label: "Payrolls",
    icon: Receipt,
    group: "Payroll",
    fullAdminOnly: true,
    pluginName: "payroll",
  },
  {
    path: "/admin/payroll/calendar",
    label: "Calendar",
    icon: CalendarDays,
    group: "Payroll",
    fullAdminOnly: true,
    pluginName: "payroll",
  },
  {
    path: "/admin/payroll/settings",
    label: "Settings",
    icon: Settings2,
    group: "Payroll",
    fullAdminOnly: true,
    pluginName: "payroll",
  },

  // Skills & KPI (Competency matrices & performance metrics)
  {
    path: "/admin/skills/catalog",
    label: "Skills Catalog",
    icon: Award,
    group: "Skills & KPI",
    pluginName: "skills",
    roles: ["admin", "superuser", "hr"],
  },
  {
    path: "/admin/skills/settings",
    label: "Skills Settings",
    icon: Settings2,
    group: "Skills & KPI",
    pluginName: "skills",
    roles: ["admin", "superuser", "hr"],
  },
  {
    path: "/admin/ticket-kpi/mappings",
    label: "Performance",
    icon: Ticket,
    group: "Skills & KPI",
    fullAdminOnly: true,
    pluginName: "ticket_kpi",
  },
  {
    path: "/admin/ticket-kpi/review",
    label: "Ticket Review",
    icon: Ticket,
    group: "Skills & KPI",
    fullAdminOnly: true,
    pluginName: "ticket_kpi",
  },

  // Governance (Access policies & permissions)
  {
    path: "/admin/resource-access",
    label: "Resource Access",
    icon: KeyRound,
    group: "Governance",
    fullAdminOnly: true,
  },

  // System (Global config, plugin ecosystem & data maintenance)
  {
    path: "/admin/global-settings",
    label: "Global Settings",
    icon: Globe,
    group: "System",
    fullAdminOnly: true,
  },
  {
    path: "/admin/plugins",
    label: "Plugins",
    icon: Settings2,
    group: "System",
    fullAdminOnly: true,
  },
  {
    path: "/admin/data-import",
    label: "Data Import",
    icon: Upload,
    group: "System",
    adminOnly: true,
    fullAdminOnly: true,
    pluginName: "data_import",
  },
];

/**
 * Build the admin sidebar nav items.
 *
 * - ``isAdmin`` (is_staff) sees everything (minus adminOnly items if not
 *   superuser/staff — kept for backward compat).
 * - ``isCRAdmin`` (scoped, non-staff) sees only items NOT marked
 *   ``fullAdminOnly`` — currently just "Users". The Control Room Access
 *   link is injected separately via the ``admin-sidebar-nav`` plugin slot.
 * - ``activePluginNames`` is the set of currently active plugin names.
 *   Items with a ``pluginName`` are only shown when that plugin is active,
 *   preventing dead links to plugin routes that don't exist when the
 *   plugin is disabled.
 */
export const useAdminNavItems = (
  isAdmin: boolean,
  isHR: boolean = false,
  isSuperuser: boolean = false,
  isCRAdmin: boolean = false,
  activePluginNames: string[] = []
) =>
  useMemo(
    () =>
      allAdminNavItems.filter((item) => {
        if (item.adminOnly && !isAdmin) return false;
        if (item.roles) {
          const roleMatches =
            (isAdmin && item.roles.includes("admin")) ||
            (isSuperuser && item.roles.includes("superuser")) ||
            (isHR && item.roles.includes("hr"));
          if (!roleMatches) return false;
        }
        if (isCRAdmin && !isAdmin && item.fullAdminOnly) return false;
        if (item.pluginName && !activePluginNames.includes(item.pluginName)) return false;
        return true;
      }),
    [isAdmin, isHR, isSuperuser, isCRAdmin, activePluginNames]
  );
