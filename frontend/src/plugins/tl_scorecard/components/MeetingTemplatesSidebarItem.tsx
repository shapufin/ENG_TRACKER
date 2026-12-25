import React from "react";
import { useLocation } from "react-router-dom";
import { FileText } from "lucide-react";
import { SidebarNavLink } from "@/components/layout/SidebarNavLink";
import { usePermissions } from "@/context/PermissionContext";

/** Admin nav entry for the wording of the meeting templates. Admins only, like its API: not HR. */
const MeetingTemplatesSidebarItem: React.FC = () => {
  const { pathname } = useLocation();
  const { isAdmin, isSuperuser } = usePermissions();
  if (!isAdmin && !isSuperuser) return null;
  return (
    <SidebarNavLink
      to="/admin/meeting-templates"
      label="Meeting templates"
      icon={FileText}
      isActive={pathname === "/admin/meeting-templates"}
    />
  );
};

export default MeetingTemplatesSidebarItem;
