import { useMemo } from "react";
import {
  LayoutDashboard,
  Clock,
  Briefcase,
  Calendar,
  CalendarDays,
  UserCheck,
  FolderKanban,
  NotebookPen,
  Puzzle,
  Shield,
  Settings,
  Ticket,
  Upload,
  Users,
  Wallet,
} from "lucide-react";

export type NavSection = "management" | "core" | "leadership" | "hr" | "skills-kpi" | "system";

export const NAV_SECTION_ORDER: NavSection[] = [
  "management",
  "core",
  "leadership",
  "hr",
  "skills-kpi",
  "system",
];

export const NAV_SECTION_LABELS: Record<NavSection, string> = {
  management: "Management",
  core: "Workspace",
  leadership: "Leadership",
  hr: "HR",
  "skills-kpi": "Skills & KPI",
  system: "System",
};

export interface NavItem {
  path: string;
  label: string;
  icon: React.ElementType;
  /** Static sidebar section this item groups under (rendered as a mono
   * uppercase label by SidebarNav). Required so new items cannot skip it. */
  section: NavSection;
  roles?: ("employee" | "team_leader" | "project_manager" | "hr" | "admin" | "superuser")[];
  /** Visible strictly when the user holds the `project_manager` role (mirrors backend IsProjectManager). */
  pmOnly?: boolean;
  /** When true, the item is only active on an exact path match (not
   * `startsWith`). Use for paths that are prefixes of other nav items
   * (e.g. `/admin` is a prefix of `/admin/plugins`). */
  exact?: boolean;
  /** Visible to a CR-only user (non-admin with ControlRoomAccess).
   * When false/absent, the item is hidden from CR-only users. The CR
   * dashboard sidebar item is injected separately via PluginSlot and
   * is unaffected by this flag. */
  crUserVisible?: boolean;
  /** Hidden from an HBPR-only user. Set this on any item whose surface the API
   * refuses an HBPR (Calendar/Leave via `HbprBlockedMixin`, a denied plugin) —
   * otherwise the link renders, the route guard bounces it, and the user gets a
   * dead link. Multi-role HBPR+TL/HR/admin users are not HBPR-only and keep
   * these items. */
  hbprHidden?: boolean;
  /** Hidden from a pure-HR user (`isHROnly`): HR has no personal overtime,
   * standby or team calendar, and Ticket KPI is not an HR surface. A flag
   * rather than dropping "hr" from `roles`, so HR who is also admin keeps the
   * item (admin is not in those items' `roles`). */
  hrOnlyHidden?: boolean;
  /** Only shown while this plugin is active (same contract as
   * `useAdminNavItems`). Set on every item a plugin owns, otherwise disabling
   * the plugin leaves a dead link. Not enforced when the caller passes no
   * `activePluginNames`. */
  pluginName?: string;
  /** Rendered at the very bottom of the nav, after section groups AND
   * plugin-injected items, separated by a divider (footer-convention item,
   * e.g. Settings). Excluded from its section's label/group flow. */
  pinToEnd?: boolean;
}

const allNavItems: NavItem[] = [
  // Management (Project Manager workspace)
  {
    path: "/pm/line-managers",
    label: "Line Managers",
    icon: Users,
    section: "management",
    roles: ["project_manager"],
    pmOnly: true,
  },
  {
    path: "/pm/team-availability",
    label: "Team availability",
    icon: CalendarDays,
    section: "management",
    roles: ["project_manager"],
    pmOnly: true,
  },
  {
    path: "/pm/leave",
    label: "Leave Requests",
    icon: Calendar,
    section: "management",
    roles: ["project_manager"],
    pmOnly: true,
  },
  {
    path: "/pm/meetings",
    label: "Meetings",
    icon: NotebookPen,
    section: "management",
    roles: ["project_manager"],
    pmOnly: true,
    pluginName: "tl_scorecard",
  },
  {
    path: "/pm/scorecard",
    label: "PM Scorecard",
    icon: FolderKanban,
    section: "management",
    roles: ["project_manager"],
    pmOnly: true,
    pluginName: "tl_scorecard",
  },
  // Workspace (Core operations & daily attendance)
  {
    path: "/dashboard",
    label: "Dashboard",
    icon: LayoutDashboard,
    section: "core",
    // An HBPR-only user has no dashboard — their home is the /hbpr workspace,
    // so this link would only bounce them there anyway.
    hbprHidden: true,
  },
  {
    path: "/overtime",
    label: "Overtime",
    icon: Clock,
    section: "core",
    roles: ["employee", "team_leader", "hr"],
    hrOnlyHidden: true,
  },
  {
    path: "/standby",
    label: "Standby",
    icon: Briefcase,
    section: "core",
    roles: ["employee", "team_leader", "hr"],
    hrOnlyHidden: true,
  },
  {
    path: "/leave-management",
    label: "Leave",
    icon: Calendar,
    section: "core",
    hbprHidden: true,
    // Pure HR works the employee-wide list under "Leave Requests", not a personal page.
    hrOnlyHidden: true,
  },
  {
    path: "/calendar",
    label: "Calendar",
    icon: CalendarDays,
    section: "core",
    hbprHidden: true,
    hrOnlyHidden: true,
  },

  // Leadership (Team oversight & approvals)
  {
    path: "/team/approvals",
    label: "Pending Approvals",
    icon: UserCheck,
    section: "leadership",
    roles: ["team_leader"],
  },
  {
    path: "/team",
    label: "Team Overview",
    icon: FolderKanban,
    section: "leadership",
    roles: ["team_leader"],
    exact: true,
  },
  {
    path: "/ticket-kpi/team",
    pluginName: "ticket_kpi",
    label: "Team Performance",
    icon: Users,
    section: "leadership",
    roles: ["team_leader"],
    exact: true,
  },
  {
    path: "/ticket-kpi/team-management",
    pluginName: "ticket_kpi",
    label: "Ticket Review",
    icon: Users,
    section: "leadership",
    roles: ["team_leader"],
  },

  // HR (Workforce & compensation operations)
  {
    path: "/hr/reports",
    label: "HR Reports",
    icon: Briefcase,
    section: "hr",
    roles: ["hr"],
  },
  {
    path: "/hr/leave-requests",
    label: "Leave Requests",
    icon: Calendar,
    section: "hr",
    roles: ["hr"],
  },
  {
    path: "/hr/team-leaders",
    label: "Team Leader Assignment",
    icon: Users,
    section: "hr",
    roles: ["hr"],
  },
  {
    path: "/hr/calendars",
    label: "Company Holidays",
    icon: CalendarDays,
    section: "hr",
    roles: ["hr"],
  },
  {
    path: "/hr/payroll/wages",
    label: "Wage Assignment",
    icon: Wallet,
    section: "hr",
    pluginName: "payroll",
    roles: ["hr"],
  },
  {
    path: "/hr/payroll/runs",
    label: "Payroll",
    icon: Wallet,
    section: "hr",
    pluginName: "payroll",
    roles: ["hr"],
  },

  // Skills & KPI (Competency & ticket metrics)
  {
    path: "/ticket-kpi/dashboard",
    pluginName: "ticket_kpi",
    label: "My Performance",
    icon: Ticket,
    section: "skills-kpi",
    // The ticket_kpi plugin is denied to an HBPR (`denied_roles`), so its route
    // never registers for them.
    hbprHidden: true,
    hrOnlyHidden: true,
  },
  {
    path: "/ticket-kpi/upload",
    pluginName: "ticket_kpi",
    label: "Import Tickets",
    icon: Upload,
    section: "skills-kpi",
    hbprHidden: true,
    hrOnlyHidden: true,
  },

  // System & Administration
  {
    path: "/admin",
    label: "Admin",
    icon: Shield,
    section: "system",
    roles: ["admin"],
    exact: true,
  },
  { path: "/admin/plugins", label: "Plugins", icon: Puzzle, section: "system", roles: ["admin"] },
  {
    path: "/settings",
    label: "Settings",
    icon: Settings,
    section: "system",
    crUserVisible: true,
    pinToEnd: true,
  },
];

export const useVisibleNavItems = (
  isAdmin: boolean,
  isHR: boolean,
  isTeamLeader: boolean,
  isEmployee: boolean,
  isSuperuser: boolean,
  isCRAdmin: boolean = false,
  isCRUser: boolean = false,
  isHBPROnly: boolean = false,
  activePluginNames?: string[],
  isHROnly: boolean = false,
  isProjectManager: boolean = false
) =>
  useMemo(() => {
    // A CR-only admin (cr_admin role, no other elevated role) uses the
    // same user shell as a CR user. The Control Room dashboard/access
    // links are injected separately via PluginSlot; Settings remains a
    // standard nav item.
    // CR admins who ALSO hold TL/HR/admin roles keep those role items.
    const isCROnlyAdmin = isCRAdmin && !isAdmin && !isSuperuser && !isHR && !isTeamLeader;
    // A CR-only user (non-admin with ControlRoomAccess, no other elevated
    // role) sees only Settings. Their primary view is /control-room/dashboard,
    // injected via PluginSlot as ControlRoomSidebarItem — NOT a standard nav
    // item. The employee /dashboard is hidden; CR users must not reach the
    // employee shell home. Multi-role users (CR + TL/HR/admin) are NOT
    // CR-only users (isCRUser is false when a higher role is present) and keep
    // their higher role's nav.
    const isCRScoped = isCRUser || isCROnlyAdmin;
    return allNavItems.filter((item) => {
      if (item.pmOnly) {
        if (!isProjectManager) return false;
        if (item.pluginName && activePluginNames && !activePluginNames.includes(item.pluginName)) {
          return false;
        }
        return true;
      }
      if (isCRScoped && !item.crUserVisible) return false;
      if (isHBPROnly && item.hbprHidden) return false;
      if (isHROnly && item.hrOnlyHidden) return false;
      if (item.pluginName && activePluginNames && !activePluginNames.includes(item.pluginName)) {
        return false;
      }
      if (!item.roles) return true;
      if (isSuperuser) return true;
      if (isAdmin && item.roles.includes("admin")) return true;
      if (isHR && item.roles.includes("hr")) return true;
      if (isTeamLeader && item.roles.includes("team_leader")) return true;
      if (isProjectManager && item.roles.includes("project_manager")) return true;
      if (isEmployee && item.roles.includes("employee")) return true;
      return false;
    });
  }, [
    isAdmin,
    isHR,
    isTeamLeader,
    isEmployee,
    isSuperuser,
    isCRAdmin,
    isCRUser,
    isHBPROnly,
    isHROnly,
    isProjectManager,
    activePluginNames,
  ]);
