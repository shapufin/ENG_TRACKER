import { useState, useMemo, useCallback, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { useUserManagement } from "@/hooks/useUserManagement";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useUsersPageBulk } from "./useUsersPageBulk";
import { usePlugins } from "@/context/PluginContext";
import { usePermissions } from "@/context/PermissionContext";
import api from "@/lib/api";
import type { TechAssignmentInput, UserProfile } from "@/types";
import type { OnChangeFn, RowSelectionState } from "@tanstack/react-table";
import type { TLFilter } from "@/types";
import { useUrlParamState } from "@/hooks/useUrlParamState";

const TL_FILTERS: readonly TLFilter[] = [
  "all",
  "employee",
  "italian_tl",
  "albanian_tl",
  "hbpr",
  "hr",
  "cr_admin",
  "project_manager",
];

/** Local mirror of the control_room plugin's ControlRoomAccess fields
 * actually consumed here and downstream (useUserColumns, PluginCRUserDialogs),
 * so core never needs a type-only import of the plugin's own type (which
 * would still break `tsc` on `remove_plugin control_room`). */
export interface CRAccessRecord {
  id: number;
  user: number;
  is_active: boolean;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  team_ids: number[];
  team_scopes: { id: number; team_name: string }[];
}

const MIN_PASSWORD_LENGTH = 6;

/** Build the {tech, level} write shape the API expects from the form's
 * separate id list and level map. Always explicit, so clearing a level in the
 * form actually clears it server-side instead of being left alone. */
export const toTechAssignments = (
  techIds: number[],
  levels: Record<number, number | null> | undefined
): TechAssignmentInput[] =>
  techIds.map((techId) => ({ tech: techId, level: levels?.[techId] ?? null }));

/** HBPR-mode payload shaping shared by the edit and create payloads. HBPR
 * hides the assignment fields entirely — omitted keys leave stored values
 * untouched server-side (absent key = unchanged), so empties must NOT be
 * sent. Hidden role flags are forced off and the authoritative roles array
 * drops every incompatible role (the server revokes managed roles missing
 * from the list). Exported for the payload-shaping tests. */
export const buildRolePayload = (form: {
  is_hbpr?: boolean;
  teams: number[];
  techs: number[];
  tech_levels?: Record<number, number | null>;
  albanian_tl: string;
  italian_tl: string;
  is_hr_user: boolean;
  is_italian_tl_role: boolean;
  is_albanian_tl_role: boolean;
  is_cr_admin?: boolean;
  is_project_manager?: boolean;
  unassign_removed_tl?: boolean;
}) => ({
  ...(form.is_hbpr
    ? {}
    : {
        ...(form.unassign_removed_tl ? { unassign_removed_tl: true } : {}),
        teams: form.teams,
        techs: toTechAssignments(form.techs, form.tech_levels),
        albanian_tl:
          form.albanian_tl && form.albanian_tl !== "none" ? Number(form.albanian_tl) : null,
        italian_tl: form.italian_tl && form.italian_tl !== "none" ? Number(form.italian_tl) : null,
      }),
  is_italian_tl_role: form.is_hbpr ? false : form.is_italian_tl_role,
  is_albanian_tl_role: form.is_hbpr ? false : form.is_albanian_tl_role,
  is_cr_admin: form.is_hbpr ? false : form.is_cr_admin,
  roles: (form.is_hbpr
    ? [form.is_hr_user && "hr", "hbpr"]
    : [
        form.is_hr_user && "hr",
        form.is_italian_tl_role && "italian_tl",
        form.is_albanian_tl_role && "albanian_tl",
        form.is_cr_admin && "cr_admin",
        form.is_hbpr && "hbpr",
        form.is_project_manager && "project_manager",
      ]
  ).filter(Boolean) as string[],
});

const emptyEditForm = {
  first_name: "",
  last_name: "",
  email: "",
  phone: "",
  code: "",
  teams: [] as number[],
  techs: [] as number[],
  tech_levels: {} as Record<number, number | null>,
  albanian_tl: "none",
  italian_tl: "none",
  is_hr_user: false,
  is_italian_tl_role: false,
  is_albanian_tl_role: false,
  is_cr_admin: false,
  is_hbpr: false,
  is_project_manager: false,
  mfa_required: false,
  unassign_removed_tl: false,
  roles: [] as string[],
  hire_date: "",
};
const emptyCreateForm = {
  username: "",
  email: "",
  first_name: "",
  last_name: "",
  password: "",
  phone: "",
  code: "",
  teams: [] as number[],
  techs: [] as number[],
  tech_levels: {} as Record<number, number | null>,
  albanian_tl: "none",
  italian_tl: "none",
  is_hr_user: false,
  is_italian_tl_role: false,
  is_albanian_tl_role: false,
  is_cr_admin: false,
  is_hbpr: false,
  is_project_manager: false,
  roles: [] as string[],
};

export const useUsersPage = () => {
  const [initialQuery] = useSearchParams();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<UserProfile | null>(null);
  const [form, setForm] = useState({ ...emptyEditForm });
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [confirmDelete, setConfirmDelete] = useState<UserProfile | null>(null);
  const [eraseTarget, setEraseTarget] = useState<UserProfile | null>(null);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  // ?role= so the command palette can open the tab that contains a given person.
  const [tlFilter, setTlFilter] = useUrlParamState("role", TL_FILTERS, "employee");
  const [techIds, setTechIds] = useState<number[]>([]);
  const [techLevelIds, setTechLevelIds] = useState<number[]>([]);
  const [noTechOnly, setNoTechOnly] = useState(false);
  const [teamIds, setTeamIds] = useState<number[]>([]);
  const { activePlugins } = usePlugins();
  const crActive = activePlugins.some((p) => p.name === "control_room");
  const [crOnly, setCrOnly] = useState(false);
  // ?q= seeds the search (command palette deep link). The server does the
  // matching, so only the debounced term reaches the query key.
  const [searchInput, setSearchInput] = useState(() => initialQuery.get("q") ?? "");
  const search = useDebouncedValue(searchInput, 300);
  // The page is remembered together with the filters it was chosen under, so any
  // filter or search change falls back to page 1 without a second, stale fetch.
  const filterSignature = JSON.stringify([
    tlFilter,
    techIds,
    techLevelIds,
    noTechOnly,
    teamIds,
    search.trim(),
    crOnly,
  ]);
  const [pageState, setPageState] = useState({ signature: filterSignature, page: 1 });
  const page = pageState.signature === filterSignature ? pageState.page : 1;
  const setPage = useCallback(
    (next: number) => setPageState({ signature: filterSignature, page: next }),
    [filterSignature]
  );
  const [bulkCommandDrawerOpen, setBulkCommandDrawerOpen] = useState(false);
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({ ...emptyCreateForm });
  const [createErrors, setCreateErrors] = useState<Record<string, string>>({});
  const [resetOpen, setResetOpen] = useState(false);
  const [resetUserId, setResetUserId] = useState<number | null>(null);
  const [resetValue, setResetValue] = useState("");
  const { isCRAdmin, isAdmin, isHR, isTeamLeader, isSuperuser } = usePermissions();
  const {
    profiles,
    profilesCount,
    teams: teamsData,
    techs,
    techFacets,
    noTechCount,
    italianTLs,
    albanianTLs,
    stats,
    isLoading,
    isError,
    error,
    updateMutation,
    updateBlockedRevocations,
    retryBlockedUpdate,
    closeUpdateBlockedDialog,
    createMutation: userCreateMutation,
    resetMutation,
    deleteMutation,
  } = useUserManagement({
    role: tlFilter,
    techIds,
    techLevelIds,
    noTechOnly,
    teamIds,
    search,
    page,
    crAccess: crActive && crOnly,
    onUpdateSuccess: () => {
      setFormOpen(false);
      setEditing(null);
      setFormErrors({});
    },
    onCreateError: (errors) => setCreateErrors(errors),
    onCreateSuccess: () => {
      setCreateOpen(false);
      setCreateForm({ ...emptyCreateForm });
      setCreateErrors({});
    },
    onResetSuccess: () => {
      setResetOpen(false);
      setResetUserId(null);
      setResetValue("");
    },
    onDeleteSuccess: () => setConfirmDelete(null),
    // A user with records is refused (409 + blockers). A superuser is offered the
    // erase override; everyone else sees the server's "deactivate instead" message.
    onDeleteError: (err) => {
      const response = err.response;
      if (!isSuperuser || response?.status !== 409 || !response.data?.blockers || !confirmDelete) {
        return false;
      }
      setEraseTarget(confirmDelete);
      setConfirmDelete(null);
      return true;
    },
  });

  // A page past the end (the last row of the last page was just deleted, or
  // another admin removed users) is a 404 from the server: fall back to page 1.
  const pageGone =
    isError && (error as { response?: { status?: number } } | null)?.response?.status === 404;
  useEffect(() => {
    // The 404 comes from the server (external state); there is no event to hang the reset on.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (pageGone && page > 1) setPage(1);
  }, [pageGone, page, setPage]);

  // Role tab + tech chips + "No tech" are all filtered server-side (see
  // useUserManagement) — "No tech" is a distinct facet value, mutually
  // exclusive with picking real tech chips (setTechIdsFiltered/
  // setNoTechOnlyFiltered below enforce that on selection).
  const filteredData = useMemo(() => profiles || [], [profiles]);

  const setTechIdsFiltered = useCallback((ids: number[]) => {
    setNoTechOnly(false);
    setTechIds(ids);
  }, []);

  const setNoTechOnlyFiltered = useCallback((value: boolean) => {
    if (value) {
      // "No tech" is mutually exclusive with any tech selection, and a level
      // filter is meaningless without one.
      setTechIds([]);
      setTechLevelIds([]);
    }
    setNoTechOnly(value);
  }, []);

  // --- Control Room plugin-aware badge/filter (zero hard plugin import) ---
  // The core UsersPage does NOT import any plugin code. It checks the plugin
  // context for active plugins and, when control_room is active, makes a
  // direct API call to the plugin's URL to resolve CR access for the visible
  // page of users. If the plugin is deactivated/removed, crActive becomes
  // false and the fetch never happens — no broken references.
  const isCROnlyAdmin = isCRAdmin && !isAdmin && !isSuperuser && !isHR && !isTeamLeader;
  const visibleUserIds = useMemo(() => filteredData.map((p) => p.user.id), [filteredData]);
  const visibleUserIdsKey = visibleUserIds.join(",");

  // Fetch ALL CR access records (active + inactive) for the visible page.
  // crAccessUserIds (active only) is derived client-side for the badge/filter.
  // crAccessByUserId (all) is used by the edit dialog, which must be able
  // to edit inactive users too.
  const { data: crAccessRecords } = useQuery({
    queryKey: ["admin", "control-room-access", visibleUserIdsKey],
    queryFn: async (): Promise<CRAccessRecord[]> => {
      const res = await api.get("/plugins/control_room/access/", {
        params: { user_id__in: visibleUserIdsKey },
      });
      return Array.isArray(res.data) ? res.data : [];
    },
    enabled: crActive && visibleUserIds.length > 0,
  });

  const crAccessUserIds = useMemo(
    () => new Set((crAccessRecords ?? []).filter((a) => a.is_active).map((a) => a.user)),
    [crAccessRecords]
  );
  const crAccessByUserId = useMemo(
    () => new Map((crAccessRecords ?? []).map((a) => [a.user, a])),
    [crAccessRecords]
  );

  // The Control Room filter is applied by the server (cr_access), so the loaded
  // page is already the filtered one.
  const crFilteredData = filteredData;

  const handleRowSelectionChange: OnChangeFn<RowSelectionState> = useCallback(
    (updater) => {
      setRowSelection((previous) => {
        const next = typeof updater === "function" ? updater(previous) : updater;
        const visibleIds = new Set(crFilteredData.map((profile) => String(profile.id)));
        return Object.fromEntries(Object.entries(next).filter(([id]) => visibleIds.has(id)));
      });
    },
    [crFilteredData]
  );

  const {
    selectedProfiles,
    bulkDeleteMutation,
    bulkUpdateMutation,
    handleBulkUpdate,
    handleBulkDelete,
    bulkBlockedRevocations,
    retryBlockedBulkUpdate,
    closeBulkBlockedDialog,
  } = useUsersPageBulk({
    filteredData: crFilteredData,
    rowSelection,
    onClearSelection: () => setRowSelection({}),
    onCloseDrawer: () => {
      setBulkCommandDrawerOpen(false);
      setBulkDeleteConfirmOpen(false);
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    updateMutation.mutate({
      id: editing.user.id,
      payload: {
        first_name: form.first_name,
        last_name: form.last_name,
        email: form.email,
        phone: form.phone,
        code: form.code || null,
        ...buildRolePayload(form),
        is_hr: form.is_hr_user,
        hire_date: form.hire_date || null,
        // Only when changed: the server refuses a staff admin touching a staff account's flag,
        // and an unchanged value must never look like an edit.
        ...(form.mfa_required !== (editing.mfa_required ?? false)
          ? { mfa_required: form.mfa_required }
          : {}),
      },
    });
  };

  // fallow-ignore-next-line complexity
  const openEdit = useCallback((profile: UserProfile) => {
    setEditing(profile);
    const roles = profile.user?.roles || [];
    setForm({
      first_name: profile.user.first_name || "",
      last_name: profile.user.last_name || "",
      email: profile.user.email || "",
      phone: profile.phone || "",
      code: profile.code || "",
      teams: profile.teams || [],
      techs: profile.techs || [],
      // techs_detail carries the level per assignment; techs is only ids.
      tech_levels: Object.fromEntries(
        (profile.techs_detail || []).map((entry) => [entry.id, entry.level?.id ?? null])
      ),
      albanian_tl: profile.albanian_tl ? String(profile.albanian_tl) : "none",
      italian_tl: profile.italian_tl ? String(profile.italian_tl) : "none",
      is_hr_user: profile.is_hr_user || roles.includes("hr"),
      is_italian_tl_role: profile.is_italian_tl_role || roles.includes("italian_tl"),
      is_albanian_tl_role: profile.is_albanian_tl_role || roles.includes("albanian_tl"),
      is_cr_admin: profile.user.is_cr_admin || false,
      is_hbpr: roles.includes("hbpr"),
      is_project_manager: roles.includes("project_manager"),
      mfa_required: profile.mfa_required ?? false,
      unassign_removed_tl: false,
      roles: roles,
      hire_date: profile.hire_date || "",
    });
    setFormErrors({});
    setFormOpen(true);
  }, []);

  const openCreate = () => {
    setCreateForm({ ...emptyCreateForm });
    setCreateErrors({});
    setCreateOpen(true);
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    userCreateMutation.mutate({
      username: createForm.username,
      email: createForm.email,
      first_name: createForm.first_name,
      last_name: createForm.last_name,
      password: createForm.password,
      phone: createForm.phone,
      code: createForm.code || undefined,
      // Same HBPR minimal-mode contract as the edit payload — shared helper.
      ...buildRolePayload(createForm),
      is_hr: createForm.is_hr_user,
    });
  };

  const openReset = useCallback((userId: number) => {
    setResetUserId(userId);
    setResetValue("");
    setResetOpen(true);
  }, []);

  const handleReset = (e: React.FormEvent) => {
    e.preventDefault();
    if (resetUserId && resetValue.length >= MIN_PASSWORD_LENGTH)
      resetMutation.mutate({ id: resetUserId, password: resetValue });
  };

  // The edit-dialog save and the bulk-drawer save are independent mutations
  // triggered from separate UI regions, so both CAN end up blocked at once.
  // updateBlockedRevocations wins the display priority, but closing/
  // cancelling must clear BOTH underlying states — otherwise Cancel only
  // dismisses the shown one and the dialog can reappear immediately,
  // showing the other block's dependents with stale resolved-state from
  // whichever was being worked on before.
  const blockedRevocations = updateBlockedRevocations ?? bulkBlockedRevocations;
  const retryBlocked = updateBlockedRevocations ? retryBlockedUpdate : retryBlockedBulkUpdate;
  const closeBlockedDialog = () => {
    closeUpdateBlockedDialog();
    closeBulkBlockedDialog();
  };
  const blockedRetrying = updateBlockedRevocations
    ? updateMutation.isPending
    : bulkUpdateMutation.isPending;

  return {
    isLoading,
    isError,
    error,
    profiles,
    profilesCount,
    stats,
    teamsData,
    techs,
    techFacets,
    noTechCount,
    italianTLs,
    albanianTLs,
    formOpen,
    setFormOpen,
    editing,
    form,
    setForm,
    formErrors,
    setFormErrors,
    confirmDelete,
    setConfirmDelete,
    eraseTarget,
    setEraseTarget,
    rowSelection,
    setRowSelection,
    handleRowSelectionChange,
    tlFilter,
    setTlFilter,
    techIds,
    setTechIds: setTechIdsFiltered,
    techLevelIds,
    setTechLevelIds,
    noTechOnly,
    setNoTechOnly: setNoTechOnlyFiltered,
    teamIds,
    setTeamIds,
    bulkCommandDrawerOpen,
    setBulkCommandDrawerOpen,
    bulkDeleteConfirmOpen,
    setBulkDeleteConfirmOpen,
    createOpen,
    setCreateOpen,
    createForm,
    setCreateForm,
    createErrors,
    setCreateErrors,
    resetOpen,
    setResetOpen,
    resetUserId,
    setResetUserId,
    resetValue,
    setResetValue,
    filteredData: crFilteredData,
    crActive,
    crOnly,
    setCrOnly,
    crAccessUserIds,
    crAccessByUserId,
    isCROnlyAdmin,
    selectedProfiles,
    updateMutation,
    userCreateMutation,
    resetMutation,
    deleteMutation,
    bulkDeleteMutation,
    bulkUpdateMutation,
    handleBulkUpdate,
    handleBulkDelete,
    handleSubmit,
    openEdit,
    openCreate,
    handleCreate,
    openReset,
    handleReset,
    blockedRevocations,
    retryBlocked,
    closeBlockedDialog,
    blockedRetrying,
    search: searchInput,
    setSearch: setSearchInput,
    page,
    setPage,
  };
};
