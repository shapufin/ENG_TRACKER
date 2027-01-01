import React, { useEffect, useMemo, useRef, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { usePermissions } from "@/context/PermissionContext";
import { usePlugins } from "@/context/PluginContext";
import { useLogout } from "@/hooks/useLogout";
import { PluginSlot } from "@/components/plugins/PluginSlot";
import { Menu } from "lucide-react";
import { Sidebar } from "./Sidebar";
import { TeamContextPill } from "./TeamContextPill";
import { MobileOverlay } from "./MobileOverlay";
import { MobileBottomNav } from "./MobileBottomNav";
import { CustomizeTabsSheet } from "./CustomizeTabsSheet";
import { usePinnedTabs } from "./hooks/usePinnedTabs";
import { MainContentTransition } from "./MainContentTransition";
import { HeaderSearch } from "./HeaderSearch";
import { MobileHeaderActions } from "./MobileHeaderActions";
import { MfaPromptModal } from "@/components/auth/MfaPromptModal";
import { CommandPalette } from "./CommandPalette";
import { navItemToPaletteItem } from "./paletteItems";
import { HeaderProfileMenu } from "./HeaderProfileMenu";
import { useVisibleNavItems } from "./hooks/useVisibleNavItems";
import { usePmSidebarBadges } from "./hooks/usePmSidebarBadges";
import { MaintenanceBanner } from "./MaintenanceBanner";
import { usePendingApprovalCount } from "@/hooks/usePendingApprovalCount";
import { DEFAULT_SITE_NAME, useSiteBranding } from "@/hooks/useSiteBranding";

export const AppShell = React.memo(() => {
  const { user } = useAuth();
  const { data: branding } = useSiteBranding();
  const {
    isAdmin,
    isHR,
    isHBPR,
    isHBPROnly,
    isHROnly,
    isTeamLeader,
    isProjectManager,
    isEmployee,
    isSuperuser,
    isCRAdmin,
    isCRUser,
  } = usePermissions();
  // Sidebar brand subtitle — higher role wins (mirrors the CR multi-role
  // rule). Uppercase display is handled by the subtitle's `uppercase` class.
  const roleSubtitle = isSuperuser
    ? "Admin"
    : isAdmin
      ? "Admin"
      : isHR
        ? "HR"
        : isTeamLeader
          ? "Team Leader"
          : isProjectManager
            ? "Project Manager"
            : isHBPR
              ? "HR Business Partner"
              : isCRUser || isCRAdmin
                ? "Control Room"
                : "Employee";
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  // Any navigation closes the phone drawer: links added by plugins never call onCloseMobile.
  // `key` also changes when the current page is tapped again.
  const [navKey, setNavKey] = useState(location.key);
  if (navKey !== location.key) {
    setNavKey(location.key);
    setMobileOpen(false);
  }
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const mobileMenuButtonRef = useRef<HTMLButtonElement>(null);
  // The calendar is the one page that wants the whole width, so it runs
  // full-bleed and auto-collapses this sidebar. The user's previous choice is
  // held here and restored when they leave.
  const isCalendar = location.pathname.startsWith("/calendar");
  // A dialog opened over a page (Visualize) keeps that page as its content path.
  // Flush pages draw their own full-width header band, so the shell adds no padding.
  const contentPath = location.state?.backgroundPathname ?? location.pathname;
  const isFlush =
    contentPath.startsWith("/tl-scorecard/meetings/") ||
    contentPath.startsWith("/pm/line-managers/");
  const collapsedBeforeCalendar = useRef<boolean | null>(null);
  const { activePlugins } = usePlugins();
  const activePluginNames = useMemo(() => activePlugins.map((p) => p.name), [activePlugins]);
  const visibleItems = useVisibleNavItems(
    isAdmin,
    isHR,
    isTeamLeader,
    isEmployee,
    isSuperuser,
    isCRAdmin,
    isCRUser,
    isHBPROnly,
    activePluginNames,
    isHROnly,
    isProjectManager
  );
  const handleLogout = useLogout();
  const { pinnedPaths, customized, setPinned, reset } = usePinnedTabs(user?.id, visibleItems);
  const paletteItems = useMemo(() => visibleItems.map(navItemToPaletteItem), [visibleItems]);

  // Ctrl/Cmd+K toggles the page palette; preventDefault beats the browser's own Ctrl+K.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  // Entering /calendar collapses the app sidebar and leaving restores whatever
  // the user had before. Desktop only (below `md` the sidebar is an overlay),
  // and deliberately keyed on the route alone: including `collapsed` would
  // re-collapse the sidebar the moment the user expands it by hand.
  useEffect(() => {
    if (
      typeof window.matchMedia !== "function" ||
      !window.matchMedia("(min-width: 768px)").matches
    ) {
      return;
    }
    if (isCalendar) {
      collapsedBeforeCalendar.current = collapsed;
      setCollapsed(true);
      return;
    }
    if (collapsedBeforeCalendar.current !== null) {
      setCollapsed(collapsedBeforeCalendar.current);
      collapsedBeforeCalendar.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCalendar]);
  // Pending-approvals nav badge (mockup: amber count pill). Reuses the
  // approval dashboard's pending-months cache; 0 renders no badge.
  const { total: pendingApprovalTotal, failed: pendingApprovalFailed } =
    usePendingApprovalCount(isTeamLeader);
  const pmBadges = usePmSidebarBadges(isProjectManager);
  const badgeMap = useMemo(() => {
    const map: Record<string, number | "!"> = {};
    if (pendingApprovalFailed) map["/team/approvals"] = "!";
    else if (pendingApprovalTotal > 0) map["/team/approvals"] = pendingApprovalTotal;
    if (pmBadges.pendingDecisionsCount > 0) {
      map["/pm/line-managers"] = pmBadges.pendingDecisionsCount;
    }
    if (pmBadges.awayTodayCount > 0) {
      map["/pm/team-availability"] = pmBadges.awayTodayCount;
    }
    return map;
  }, [
    pendingApprovalFailed,
    pendingApprovalTotal,
    pmBadges.awayTodayCount,
    pmBadges.pendingDecisionsCount,
  ]);

  return (
    <div className="bg-background text-foreground flex h-dvh overflow-hidden">
      <MobileOverlay isOpen={mobileOpen} onClose={() => setMobileOpen(false)} />

      <Sidebar
        items={visibleItems}
        collapsed={collapsed}
        mobileOpen={mobileOpen}
        mobileMenuButtonRef={mobileMenuButtonRef}
        onToggleCollapse={() => setCollapsed(!collapsed)}
        onCloseMobile={() => setMobileOpen(false)}
        user={user}
        roleSubtitle={roleSubtitle}
        badgeMap={badgeMap}
        onLogout={handleLogout}
      />

      <main className="admin-canvas flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <div className="border-border bg-card/30 flex items-center justify-between gap-2 border-b px-3 pt-[calc(0.75rem+var(--safe-area-top))] pb-3 backdrop-blur-sm md:hidden">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <button
              ref={mobileMenuButtonRef}
              type="button"
              onClick={() => setMobileOpen(true)}
              className="hover:bg-accent flex h-11 w-11 shrink-0 items-center justify-center rounded-md"
              aria-label="Open menu"
              aria-expanded={mobileOpen}
              aria-controls="app-mobile-sidebar"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="truncate font-semibold">
              {branding?.site_name || DEFAULT_SITE_NAME}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <PluginSlot slot="header-mobile" />
            <MobileHeaderActions
              user={user}
              roleSubtitle={roleSubtitle}
              onOpenSearch={() => setPaletteOpen(true)}
              onLogout={handleLogout}
              onCustomizeTabs={() => setCustomizeOpen(true)}
            />
          </div>
        </div>
        <div className="border-border bg-card/10 hidden border-b px-8 py-3 backdrop-blur-sm md:flex md:items-center md:justify-between md:gap-4">
          <div className="flex min-w-0 items-center gap-2">
            <TeamContextPill />
          </div>
          <div className="flex flex-1 items-center justify-center px-4">
            <HeaderSearch items={visibleItems} />
          </div>
          <div className="flex items-center gap-2">
            <PluginSlot slot="header-desktop" />
            <HeaderProfileMenu user={user} roleSubtitle={roleSubtitle} onLogout={handleLogout} />
          </div>
        </div>
        <MainContentTransition
          pathname={contentPath}
          className={isCalendar ? "flex h-full min-h-0 flex-col" : "h-full"}
          fill={isCalendar}
        >
          <div
            className={
              isCalendar
                ? "flex min-h-0 w-full flex-1 flex-col overflow-hidden"
                : isFlush
                  ? "w-full"
                  : "mx-auto w-full max-w-screen-2xl p-4 md:p-6 lg:p-8"
            }
          >
            <MaintenanceBanner />
            <Outlet />
          </div>
        </MainContentTransition>
        <MobileBottomNav
          items={visibleItems}
          pinnedPaths={pinnedPaths}
          badgeMap={badgeMap}
          onOpenMore={() => setMobileOpen(true)}
          moreOpen={mobileOpen}
        />
      </main>
      <CustomizeTabsSheet
        open={customizeOpen}
        onOpenChange={setCustomizeOpen}
        items={visibleItems}
        pinnedPaths={pinnedPaths}
        customized={customized}
        onSave={setPinned}
        onReset={reset}
      />
      <MfaPromptModal />
      <CommandPalette
        items={paletteItems}
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        userId={user?.id}
      />
    </div>
  );
});
