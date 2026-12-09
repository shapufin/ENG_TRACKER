# Ticket KPI Review, AutoMatch & My Performance Layout — Design & Implementation Plan

A Line Manager (`albanian_tl`) currently sees their own uploads on Ticket Review and their own pending auto-matched ticket links on Team Performance, yet every review action on their own records fails with a 403/skip error because `_is_tl_for_user` rejects self-review; meanwhile, `AutoMatchReview` renders on Team Performance instead of Ticket Review, and My Performance exhibits a large empty white space below the paginated ticket records table. This plan aligns the review permission and queue placement so Line Managers can review their own uploads, auto-matches, and documents, moves `AutoMatchReview` onto Ticket Review, and diagnoses and fixes the My Performance layout overflow live in the browser.

## Terms

- **Line Manager** (`albanian_tl`): Leads a team of engineers and reviews their uploads, links, and documents. Avoid: *Albanian TL*.
- **Manager** (`italian_tl`): Reporting line above measured team members and Line Managers. Avoid: *Italian TL*.

## Why

1. On **Team Performance**, `AutoMatchReview` ("Pending KPI ticket matches") displays the Line Manager's own pending overtime/standby links (e.g., `enri.demnushi`), and should live on **Ticket Review** rather than both pages or Team Performance.
2. On **Ticket Review**, bulk reviewing 10 imports fails with `Reviewed 0 import(s); skipped 10 (Only administrators or the user's team leader can review this upload.)` even though the Line Manager has permission for their team.
3. On **My Performance**, scrolling down past the paginated `MemberTicketRecordsTable` (`66 results · Page 1 of 3`) reveals a large empty white area with the Documents section not visible.

## Locked decisions

### Q1 — Line Manager self-review permission

**Decision:** **B — Allow a Line Manager to review their own uploads, links, and documents.**

| Option | UX | Correct | Risk | Cost |
| --- | --- | --- | --- | --- |
| A. Keep self-review forbidden; exclude own records from queues | good | good | good | good |
| **B. Allow a Line Manager to review their own uploads, links, and documents** | **good** | **mixed** | **poor** | **good** |
| C. Keep self-review forbidden; show own records read-only in Ticket Review | mixed | good | good | good |
| D. Auto-confirm a Line Manager's own uploads and auto-matches | good | poor | poor | good |

- **Why other options lost:** Option A and C keep a four-eyes restriction that blocks a Line Manager from clearing their own queue when no higher leader or admin is actively reviewing them; Option D silently bypasses explicit review. Option B was chosen by the user to unblock Line Managers on their own team/personal queues.

### Q2 — Placement of Pending KPI ticket matches (`AutoMatchReview`)

**Decision:** **A — Move `AutoMatchReview` to Ticket Review only (remove from Team Performance).**

| Option | UX | Correct | Risk | Cost |
| --- | --- | --- | --- | --- |
| **A. Move AutoMatchReview to Ticket Review only (remove from Team Performance)** | **good** | **good** | **good** | **good** |
| B. Keep on Team Performance only, filtered to team members and selected month | mixed | good | mixed | good |
| C. Compact pending count banner on Team Performance + full list on Ticket Review | good | good | good | mixed |

- **Why other options lost:** Option B leaves an action queue inside an analytics/reporting page; Option C adds extra banner chrome and maintenance cost on Team Performance. Option A is best on every axis.

### Q4 — Uniform self-review rule across uploads, links, and documents

**Decision:** **A — Apply uniformly to all three (uploads, auto-matched links, and documents) when the caller is a Line Manager.**

| Option | UX | Correct | Risk | Cost |
| --- | --- | --- | --- | --- |
| **A. Apply uniformly to all three (uploads, auto-matched links, and documents)** | **good** | **good** | **mixed** | **good** |
| B. Allow self-review for uploads and links only; keep documents restricted | mixed | mixed | good | good |

- **Why other options lost:** Option B creates inconsistent behavior where a Line Manager can review their own batch and auto-match in Ticket Review, yet gets a 403 on their own document. Option A keeps one shared permission rule (`_can_tl_review_for_user`), accepting the `mixed` risk of removing four-eyes on a Line Manager's own KPI records.

## Routine choices

- **Q3 (My Performance white space):** Start the local dev server, reproduce My Performance in the browser to pinpoint the exact offending DOM element/CSS rule, and fix the layout bug (**A**).
- **Q5 (AutoMatchReview month filtering on Ticket Review):** Show all pending auto-matches across all months in a compact card above the table, hidden when empty (**A**).

## Verified facts

- `_get_tl_team_members(user)` (`plugins/ticket_kpi/viewsets.py:1663`) returns `(user.profile.get_team_member_ids() - italian_tl_user_ids()) | {user.id}`.
- `_is_tl_for_user(tl_user, target_user)` (`plugins/ticket_kpi/viewsets.py:1667-1678`) explicitly returns `False` when `tl_user == target_user`.
- `team_batches` (`plugins/ticket_kpi/viewsets.py:895`) and `_TicketLinkViewSet.get_queryset` (`:2443`) use `_get_tl_team_members`, so they include the Line Manager's own records; `_review_batch_or_reason`, `unreview_batch`, `_TicketLinkViewSet.review`, and document review/unreview now use `_can_tl_review_for_user`.
- `AutoMatchReview` (`frontend/src/plugins/ticket_kpi/components/links/AutoMatchReview.tsx`) was moved from `TicketKPITeamPage.tsx` (Team Performance) to `TicketKPITeamManagementPage.tsx` (Ticket Review).

## Risks

- Allowing Line Managers to self-review removes the four-eyes check for a Line Manager's own KPI uploads, auto-matched links, and documents.
