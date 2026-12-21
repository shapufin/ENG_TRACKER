import React from "react";
import { useLocation } from "react-router-dom";
import { Bell } from "lucide-react";
import { SidebarNavLink } from "@/components/layout/SidebarNavLink";
import { usePermissions } from "@/context/PermissionContext";

const NotificationSettingsAdminSidebarItem: React.FC = () => {
  const location = useLocation();
  const { isAdmin, isSuperuser, isHR, isTeamLeader, isCRAdmin } = usePermissions();
  const isActive =
    location.pathname === "/admin/notifications" ||
    location.pathname.startsWith("/admin/notifications/");

  // CR-only admins are scoped to /admin/users and /admin/control-room/* only.
  const isCROnlyAdmin = isCRAdmin && !isAdmin && !isSuperuser && !isHR && !isTeamLeader;
  if (isCROnlyAdmin || (!isAdmin && !isSuperuser)) return null;

  return (
    <SidebarNavLink
      to="/admin/notifications"
      label="Notifications"
      icon={Bell}
      isActive={isActive}
    />
  );
};

export default NotificationSettingsAdminSidebarItem;
