import React from "react";
import { FileSearch } from "lucide-react";
import { useLocation } from "react-router-dom";
import { SidebarNavLink } from "@/components/layout/SidebarNavLink";
import { usePluginPermissions } from "@/hooks/usePluginPermissions";
import { usePermissions } from "@/context/PermissionContext";

const AuditLogSidebarItem: React.FC = () => {
  const location = useLocation();
  const { canView } = usePluginPermissions();
  const { isAdmin, isSuperuser, isHR, isTeamLeader, isCRAdmin } = usePermissions();
  const isActive =
    location.pathname === "/admin/audit-logs" || location.pathname.startsWith("/admin/audit-logs/");

  // CR-only admins are scoped to /admin/users and /admin/control-room/* only.
  // They must not see non-CR admin plugins in the Extensions flyout, even if
  // is_public=True grants them plugin view permission.
  const isCROnlyAdmin = isCRAdmin && !isAdmin && !isSuperuser && !isHR && !isTeamLeader;
  if (isCROnlyAdmin || !canView("audit_log")) return null;

  return (
    <SidebarNavLink
      to="/admin/audit-logs"
      label="Audit Logs"
      icon={FileSearch}
      isActive={isActive}
    />
  );
};

export default AuditLogSidebarItem;
