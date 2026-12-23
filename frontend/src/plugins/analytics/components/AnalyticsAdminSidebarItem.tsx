import React from "react";
import { useLocation } from "react-router-dom";
import { BarChart3 } from "lucide-react";
import { SidebarNavLink } from "@/components/layout/SidebarNavLink";
import { usePluginPermissions } from "@/hooks/usePluginPermissions";
import { usePermissions } from "@/context/PermissionContext";

const AnalyticsAdminSidebarItem: React.FC = () => {
  const location = useLocation();
  const { canView } = usePluginPermissions();
  const { isAdmin, isSuperuser, isHR, isTeamLeader, isCRAdmin } = usePermissions();
  const isActive =
    location.pathname === "/admin/analytics" || location.pathname.startsWith("/admin/analytics/");

  // CR-only admins are scoped to /admin/users and /admin/control-room/* only.
  const isCROnlyAdmin = isCRAdmin && !isAdmin && !isSuperuser && !isHR && !isTeamLeader;
  if (isCROnlyAdmin || !canView("analytics")) return null;

  return (
    <SidebarNavLink to="/admin/analytics" label="Analytics" icon={BarChart3} isActive={isActive} />
  );
};

export default AnalyticsAdminSidebarItem;
