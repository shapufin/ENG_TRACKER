# Organigrama Plugin Invariants

## Live Chart (read-only)

People-centric, read-only; hierarchy from `italian_tl`/`albanian_tl`, Techs
provide secondary grouping. Team membership is only a TL-scope source. Who sees
what: "Scope by reader" below. Employees without Tech remain under their
Line Manager; only shared active Techs render. Plugin view permission is public. Frontend entry:
`frontend/src/plugins/organigrama/`; React Flow/Dagre graphs open by default.
Below 768px readers can switch the live chart to a list.

The live tree and published chart list load independently. If one fails,
the other remains usable. If a selected published chart fails, readers
can switch sources when another is available. Retry reloads only the
failed source. A 403 offers no Retry for that source.

### Scope by reader (2026-12-29)

`build_scoped_tree`, first match wins:

- staff, superuser, HR: full tree;
- Manager / Line Manager: own subtree (`get_team_member_ids()`);
- HBPR and paired Project Manager: the company tree narrowed by `narrowed_visible_user_ids` (their Line Managers,
  those teams and the Manager above each); also the lazy `subtree/` scope;
- everyone else, an unpaired PM included: their own chain plus Tech siblings.

Every Line Manager node carries `project_manager`. Chart cards are `NODE_WIDTH` wide, the same figure the dagre layout
spaces by. Custom charts have their own audience rules (below).

### Backend invariants

- `build_full_tree()` is batch-fetched (~3 queries) with
  `prefetch_related`; never a helper call per leader. Team sub-hierarchies removed; grouping is Tech-based.
- `build_subtree()`/`build_chain()` scope through
  `profile.get_team_member_ids()`; `_build_chain_tech_siblings()` uses the
  same scope. Never bypass with direct FK filtering.
- `role_badge()` (was `_role_badge`) uses the loaded
  `role_codes` cache, not `.exists()`-based TL properties. All tree-builder
  querysets filter active users.
- Tree builders return empty chain for users without profiles.
  `OrganigramaViewSet` is authenticated, paginated; `/subtree/` validates
  node type/id, enforces scope, raises `PermissionDenied` out of scope.
- `_person_node()` puts `tech_levels` (display strings like
  `"Infrastructure L3"`) on every person node, read through
  `apps.users.services.tech_assignments.format_assignments`. Every queryset
  that feeds it MUST prefetch `tech_assignments__tech` +
  `tech_assignments__level` (or the `profile__`-prefixed pair on a `User`
  queryset) or it is one query per node. That means the tree builder's six
  querysets **and** the viewset's three lazy-load ones
  (`_person_children` x2, `_tech_children`) — the two files are separate code
  paths and the viewset was missed once already. Guarded by
  `TestSubtreeTechLevelQueryBudget`, which measures growth across 3 -> 15
  members rather than an absolute count. Grouping stays by Tech; do not add a
  level tier to the tree.

## Admin Builder (custom charts)

Custom charts are editable drafts with immutable `OrgChartRevision`
snapshots on publish. Models: `OrgChart`, `OrgChartNode`, `OrgChartEdge`,
`OrgChartRevision`, `OrgChartAudienceRole`, `OrgChartAudienceGroup`.

### Semantic contract (Phase 1 lock)

- `reports_to`/`contains` edges = hierarchy (validated, cycle-checked).
- `group_uuid` = visual container membership only; target must be a
  `CONTAINER_SHAPE_TYPES` shape; visual cycles rejected; non-container
  targets rejected by `graph_validation.validate_graph()`.
- Legacy `OrgChartNode.parent` FK removed (migration `0005`). Never
  re-add — hierarchy from edges only.
- Audience modes: `all_authenticated`, `selected` (role OR group),
  `private_admin` (staff/superuser). `list_visible_chart_ids()` must stay
  in parity with `user_can_view_chart()`. `OrgChartWriteSerializer`
  validates targets in every mode; selected requires one valid target.
- `OrgChartDraftSaveSerializer` imports `MAX_NODES_PER_CHART`/
  `MAX_EDGES_PER_CHART` from models (never hardcode limits).

### Frontend admin hooks

`useOrganigramaAdmin.ts`: invalidate `ADMIN_KEY` + public
`["organigrama","visible"]`/`["organigrama","published",id]` keys on
publish/unpublish/audience. `useSaveDraft` uses `setQueryData` (NOT
`invalidateQueries`) — syncs `revision_number`, avoids 409 on rapid save
and refetch overwriting post-save edits.

### Frontend builder pure helpers

`groupHelpers.ts` (coordinate math: group/ungroup/duplicate/delete,
`nodeWidth`/`nodeHeight`, `nodeLayoutProps`, `orderNodesParentFirst`),
`viewerHelpers.ts` (`filterHierarchy` for search parity). Orchestration
hooks: `useBuilderSelection`, `useBuilderGraphOps`.

### React Flow invariants

- Containers use `style:{width,height}` + `zIndex:0` (not top-level
  dims/`-1`). **Parents must precede children** — call
  `orderNodesParentFirst()` after API load/group creation. `BuilderNode`
  fills containers with `width:100%,height:100%`; group drag via
  `.builder-group-drag-handle`. Never add a manual delta-applier
  (double-moves children). `onNodesChange` passes select changes through
  for marquee selection.
- Edge invariants: 5 custom edge components in `BuilderEdge.tsx`
  (`BaseEdge`+inline stroke). `markerEnd` MUST be an OBJECT
  (`{type:MarkerType.ArrowClosed,color}`), never a URL string. Use
  `builderEdgeProps()` for all edge creation. Never use Tailwind `className`
  for edge stroke — only inline styles work. `CustomChartViewer.tsx` shares
  `builderEdgeTypes`.

### Shape-change migration

`updateSelectedNode` migrates dims between `style:{width,height}`
(container) and top-level (non-container) on `shape_type` change. Ungrouping
removes edges to the deleted container. Publish locks the chart before
reading/validating the draft. Audience writes accept only allowlisted roles
and existing groups.

## Hardening (2026-08-19) — intentional trade-offs

- Draft save = full graph replacement (atomic delete/recreate, 500-node/
  750-edge limits). Do NOT change without measured perf evidence.
- Stable identity = `node_uuid`/`edge_uuid`, NOT DB PK. Never reference
  draft PKs; use UUIDs or `OrgChartRevision` snapshots.
- `validate_graph()` rejects duplicate `node_uuid` with structured errors;
  `save_draft()` uses explicit UUID lookup (never positional `zip()`).
- `OrgChartWriteSerializer.create()`/`.update()` wrap chart + audience in
  `transaction.atomic()`.
- Frontend vocabularies generated: `scripts/generate_organigrama_meta.py`
  → `generatedMeta.ts`; `--check` detects drift. Import types from
  `types.ts`, arrays/sets from `generatedMeta` directly.
- `OrgChartPublishSerializer` validates `change_summary` (string, max
  500, allow_blank, non-string rejected).
- `tree_builder.role_badge()` is the single source of truth for TL/HR/
  admin/employee classification; `OrganigramaViewSet._person_children`
  delegates to it.
- `list_visible_chart_ids()` = 3 constant queries at 200 charts. Parity
  with `user_can_view_chart()` is test-locked. No rewrite warranted.
