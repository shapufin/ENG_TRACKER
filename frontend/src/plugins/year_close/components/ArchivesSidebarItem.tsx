import React from "react";
import { useLocation } from "react-router-dom";
import { FolderArchive } from "lucide-react";
import { SidebarNavLink } from "@/components/layout/SidebarNavLink";
import { usePermissions } from "@/context/PermissionContext";

/** Admin nav entry for the Archives page. Superuser-only, like the page. */
const ArchivesSidebarItem: React.FC = () => {
  const location = useLocation();
  const { isSuperuser } = usePermissions();
  const isActive =
    location.pathname === "/admin/archives" || location.pathname.startsWith("/admin/archives/");

  if (!isSuperuser) return null;

  return (
    <SidebarNavLink
      to="/admin/archives"
      label="Archives"
      icon={FolderArchive}
      isActive={isActive}
    />
  );
};

export default ArchivesSidebarItem;
