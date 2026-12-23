import React from "react";
import { DatabaseBackup } from "lucide-react";
import { useLocation } from "react-router-dom";
import { SidebarNavLink } from "@/components/layout/SidebarNavLink";
import { usePermissions } from "@/context/PermissionContext";

const BackupSidebarItem: React.FC = () => {
  const location = useLocation();
  const { isSuperuser } = usePermissions();
  const isActive =
    location.pathname === "/admin/backup-restore" ||
    location.pathname.startsWith("/admin/backup-restore/");

  // Superuser-only, matching the backend's hard gate: a full restore can
  // overwrite or delete any row, so this never opens up to staff/plugin
  // grants the way other plugin admin pages do.
  if (!isSuperuser) return null;

  return (
    <SidebarNavLink
      to="/admin/backup-restore"
      label="Backup & Restore"
      icon={DatabaseBackup}
      isActive={isActive}
    />
  );
};

export default BackupSidebarItem;
