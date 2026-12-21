import React from "react";
import { Navigate, Outlet } from "react-router-dom";
import { usePermissions } from "@/context/PermissionContext";

/**
 * Guards Project Manager routes. Mirrors backend `IsProjectManager` strictly:
 * only users holding the `project_manager` role may enter (superusers without
 * the role are redirected to `/dashboard`).
 */
export const PMRoute: React.FC = () => {
  const { isProjectManager } = usePermissions();

  if (!isProjectManager) {
    return <Navigate to="/dashboard" replace />;
  }

  return <Outlet />;
};
