import React from "react";
import { useLocation } from "react-router-dom";
import { Shield } from "lucide-react";
import { SidebarNavLink } from "@/components/layout/SidebarNavLink";
import { usePermissions } from "@/context/PermissionContext";

const ControlRoomAdminSidebarItem: React.FC = () => {
  const location = useLocation();
  const { isAdmin, isSuperuser, isCRAdmin } = usePermissions();
  const isActive =
    location.pathname === "/admin/control-room" ||
    location.pathname.startsWith("/admin/control-room/") ||
    location.pathname === "/control-room/access" ||
    location.pathname.startsWith("/control-room/access/");

  if (!isAdmin && !isSuperuser && !isCRAdmin) return null;

  return (
    <SidebarNavLink
      to="/admin/control-room/access"
      label="Control Room Access"
      icon={Shield}
      isActive={isActive}
    />
  );
};

export default ControlRoomAdminSidebarItem;
