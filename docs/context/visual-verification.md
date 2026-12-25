# Visual Verification Tooling (visual-verify + fingerprints)

Structured UI verification for frontend refactors. Captures accessibility +
computed styles + bounds per landmark region as diffable JSON fingerprints,
diffs them against baselines, and detects code inconsistencies. Use this
BEFORE and AFTER any UI refactor to prove the rendered UI is unchanged (or to
get precise, structured evidence of what changed).

## Files

| File | Role |
|---|---|
| `frontend/scripts/visual-fingerprint.mjs` | Core engine: `extractFingerprint(page)`, `diffFingerprints(baseline, current)`, `detectInconsistencies(fp)`, formatters. Pure diff/detect functions are unit-tested. |
| `frontend/scripts/visual-fingerprint.test.mjs` | 32 node:test unit tests (`node --test scripts/visual-fingerprint.test.mjs` from `frontend/`). |
| `frontend/scripts/visual-verify.mjs` | CLI runner: `capture` / `verify` / `diff` / `check` / `compare`. |
| `frontend/scripts/modal-audit.mjs` | Static gate for the modal scroll contract (forbidden class patterns; exit 1 + file:line). No browser needed. |
| `frontend/scripts/modal-capture.mjs` | Interactive open-modal captures (dark+light × desktop+mobile) with overflow + dialog-geometry report. Same JWT auth pattern. Output: `design-screenshots/modals/` (gitignored). |
| `design-fingerprints/` (repo root, gitignored) | Output: `*.json` baselines, `manifest.json`, `diff-report.txt`, `inconsistency-report.txt`, `audit-*.json`. |

## Commands (from `frontend/`, both servers running)

```bash
# Capture baselines — whole app (6 roles x 2 themes x 2 viewports x routes)
node scripts/visual-verify.mjs capture

# Filtered capture
node scripts/visual-verify.mjs capture --role=employee --theme=dark --paths=dashboard,overtime

# After a refactor: re-capture + diff vs baselines. Exit 1 on regression.
node scripts/visual-verify.mjs verify [--role=...] [--theme=...] [--paths=...]

# Inconsistency check on saved fingerprints (no browser needed). Exit 1 on errors.
node scripts/visual-verify.mjs check [--dir ../design-fingerprints]

# Offline diff of two fingerprint dirs (no browser)
node scripts/visual-verify.mjs diff --old <dir> --new <dir>

# Compare live pages against the design-screenshots reference folder
node scripts/visual-verify.mjs compare --ref ../design-screenshots/desktop-dark [--role=...] [--paths=...]

# Open-modals only: static gate (no browser) + interactive captures (browser).
# Fingerprints/designlang extracts always report "modals": [] (closed on load)
# and must never be used as modal evidence.
node scripts/modal-audit.mjs
node scripts/modal-capture.mjs --tag=baseline [--only=user-status,add-skill] [--strict]
```

Prerequisites: Django on `127.0.0.1:8000` (`python manage.py runserver
127.0.0.1:8000 --noreload`) + Vite on `127.0.0.1:5173` (`npm run dev -- --host
127.0.0.1`) + `npx playwright install chromium`.

## Playwright E2E specs (the behavioural half of browser evidence)

Fingerprints prove the UI *renders* the same; they say nothing about
authorization. `frontend/e2e/*.spec.ts` covers behaviour against the real
stack, and `playwright.config.ts` starts BOTH servers itself
(`reuseExistingServer` outside CI), so a spec run needs no manual setup.

- **Every UI gate is paired with the API that must refuse it.** Client-side
  guards are presentation only, so each UI expectation in the HBPR spec
  (`e2e/hbpr-governance.spec.ts`, tests over HBPR-only / Line Manager / admin /
  employee personas) is paired with the endpoint status the API must return
  regardless of what the browser renders.
- **`APIResponse.body` is a Buffer, not parsed JSON.** `created.body.id` is
  `undefined` and the assertion fails while the API is correct — use
  `await created.json()`. This cost a debugging cycle on 2026-10-02; the
  failure looked exactly like a backend bug because the row *was* present in
  the list response.
- **Specs must be re-run-safe.** The HBPR admin lifecycle seeds its replacement
  assignment with `effective_from = open.effective_from + 1 day` (always past,
  always current), and assertions on the assignments table use `.first()`
  because retained history legitimately renders the pair more than once — a
  bare `getByText(...)` hits a strict-mode violation on the second run.
- **Guard-only redirects live in two places on purpose**: `GUARD_ONLY` in
  `visual-route-manifest.mjs` (declarative, consumed by the manifest contract
  test) and `e2e/visual-guards.spec.ts` (executable). Keep them in sync —
  adding a row to one without the other is the documented drift.
- Fixture users come from `python manage.py seed_e2e_data`; log in with the helpers in `e2e/helpers.ts`. Never put
  production credentials in a spec.
- **E2E payroll and TL-close flow**: run `migrate`, `seed_e2e_data` and `seed_payroll_rules` with
  `DJANGO_SETTINGS_MODULE=config.settings_e2e`, then give each paid e2e employee a `WageAssignment` (payroll skips users
  without one). A leader closes a month at `/team/approvals`. Finalize on `/admin/payroll/runs/<id>` stays disabled until
  every scope is closed.
- **Confirm the database before writing scratch data**: a server started without `config.settings_e2e` writes to `db.sqlite3`. Check the listener on port 8000 (`netstat -ano`) and the target with `django.conf.settings.DATABASES['default']['NAME']` before any dummy data is created. Clean up only rows you created, matched by id and description.
- **CloakBrowser pitfalls**: `browser_find` needs `text` or `regex` (an empty call returns an error and dumps the full tool list); `browser_type` takes `target` (the snapshot ref), not `ref`; refs go stale after any click or navigation, so re-snapshot before the next action.

## Architecture / conventions

- **Fingerprint format** (JSON, version 1): `page` (url/title/viewport/theme)
  + `regions` keyed by landmark role (`banner`, `main`, `navigation`,
  `complementary`, `contentinfo`) each with `components[]`
  (`id`, `role`, `name`, `bounds`, `visible`, `backgroundColor`, `color`,
  `fontSize`, `display`, `textOverflow`). Composite ID:
  `region/role[:tag]["name"]` — headings include their level
  (`heading:h1`) so page titles and same-named table headers don't collide.
- **Auth**: reuses the scrape-screenshots pattern — JWT generated via
  `manage.py shell` (never the throttled login endpoint), refresh endpoint
  intercepted by Playwright route mock, `localStorage` user + theme injected.
- **Throttle safety**: ONE browser context per role×theme, SPA navigation
  (`pushState` + `popstate`) between routes, viewport switches via
  `setViewportSize()` (no reload). Tokens are generated PER ROLE (fresh JWT
  per role batch) — generating all tokens up front expires mid-run.
- **Modal-capture budget — hard rule (2026-09-08, reaffirmed 2026-09-09)**:
  repeated FULL `modal-capture` runs exhaust the DRF `user 1000/hour`
  throttle (429s, per-user windows). Exactly TWO full runs per project —
  a baseline before the first intentional change and a final `after` for
  the closing diff. Every run in between uses targeted
  `--only=<family> --tag=<phase>-<family>` (4 loads each). Never touch the
  backend throttle to make captures pass. `modal-capture.mjs` regenerates
  tokens per viewport batch for the same reason.
- **`extract-design-all-pages.mjs` has no route/role filter** — it crawls
  every route for every role and is comparably expensive to a full
  `modal-capture` run. For a scoped design-drift check on 1-2 touched
  pages, call `npx designlang <url> --storage-state <role-file> --out <dir>
  --name <slug> --wait 2500 --dark --no-prompts --no-design-md --no-history
  -q` directly instead of the all-pages driver. Regenerate a role's storage
  state first with `node scripts/_gen-storage-state.mjs <role>` (JWTs expire
  ~5 min). Read back `*-dark-mode.json` (token values) and `*-visual-dna.json`
  (gradient/shadow/radius signals) for drift; `*-form-states.json`'s
  `"modals": []` is expected — closed on load, not evidence either way.
- **Dedup**: shared routes (`/login`) captured once; admin-layout routes are
  skipped for non-admin roles; dynamic `:param` routes resolve via
  `resolveDynamicFixtures` (read-only, shared with scrape/prerender).
- **Tolerances** (`TOLERANCES` in visual-fingerprint.mjs): width ±50px,
  height ±30px, x/y ±100px — reflow noise below these is not reported.
- **Output is agent-readable**: deterministic ordering, stable IDs, exact
  old→new values. `verify` exit 1 = regression; `check` exit 1 = errors.

## Detector semantics (what is and isn't a defect)

- `display: none` elements are responsive duplicates (desktop table + mobile
  card both in DOM) — skipped by zero-dimension / not-visible /
  missing-name checks, NOT defects.
- **The skip keys on the element's OWN computed `display`** — an element hidden
  by an *ancestor* (`hidden md:block`, an off-canvas/translated panel) keeps its
  own `display` (`flex`, `inline-flex`, …) and is **still reported**. **Triage rule: `visible: false` + 0×0 bounds = an
  ancestor-hidden responsive duplicate.** Only a zero-width element that is
  `visible: true` (and not `display: none`) is a real defect.
- Text overflow = REAL truncation only (`scrollWidth > clientWidth` under
  hidden/clip overflow). Default `clip` state is not flagged.
- Accessible-name resolution checks `aria-label` → `aria-labelledby` →
  `title` → text → placeholder → `label[for]` for ANY element with an id
  (Radix renders checkboxes/switches as buttons — label association still
  applies).
- `inconsistent-background` on same-role buttons is severity `info`
  (primary vs secondary is often intentional) — review, don't auto-fix.
- Compare drift within one theme: dark and light differ on purpose.
- The accessible tree is theme-invariant by design, so identical component
  *names* across a dark/light pair prove nothing. Compare the recorded
  `color`/`backgroundColor` (e.g. the HBPR workspace h1 is `rgb(225,231,239)`
  in dark vs `rgb(15,23,41)` in light) and `bounds` across a desktop/mobile
  pair (x=296 with the sidebar open vs x=16 on mobile) to prove the captures
  really differ.

## Audit workflow (established 2026-09-07)

1. `capture` (full) → run the aggregation ad-hoc (group issues by
   type/severity/page; per-theme cross-page drift; theme + viewport
   structural deltas; console/network errors per fingerprint).
2. Trace top issues to source (fingerprints give region + composite ID +
   exact computed values).
3. Fix TDD red→green; re-run `check` to confirm the issue class is gone.
4. Re-`capture` to refresh baselines after intentional visual changes —
   stale baselines make `verify` report the fix itself as a regression.

## Known gotchas

- **`capture` WIPES the output dir wholesale** (`rm -rf design-fingerprints/`
  before writing) — there is no incremental/merge mode, so a role-scoped
  `capture --role=hr` run **destroys every other role's baselines**. Either
  re-capture all roles, or back the directory up first, run the scoped capture,
  and copy the missing files back (the `check` command reads every `*.json` in
  the dir and ignores `manifest.json`, so merging files is enough for `check`;
  merge the manifest arrays too if you intend to run `verify`). `design-fingerprints/`
  is git-ignored, so wiping it costs nothing but a re-capture.
- **A 429 during capture looks like an auth failure, not a rate limit.** The
  SPA receives the throttled response and bounces to `/login`, so the log says
  `SKIP <role>/<route>/<vp>/<theme>: redirected to /login (auth failed)` for
  every remaining route of that role — no "429" appears anywhere. If one whole
  role fails from its first capture while the previous role was fine, suspect
  the throttle, not the credentials. Dev uses **LocMemCache**, so **restarting
  the dev `runserver` clears the counters** — that is the sanctioned recovery;
  never edit the throttle rates (see the modal-capture budget rule above).
  Observed 2026-10-02: `hr` (heavy HR pages) exhausted its own 1000/hour budget
  twice in one session; `admin` once mid-role, leaving only its dark-theme
  captures (recover by re-capturing that role and merging).
- **Adding a capture role needs TWO edits**: `ROLE_FIXTURES` in
  `visual-route-manifest.mjs` (a `null` fixture silently skips the role) **and**
  the default role list in `visual-verify.mjs` (3 places: capture, verify,
  matrix). `hbpr` was added 2026-10-02 — the first role whose visual surface is
  a single workspace page (`/hbpr`); its non-workspace routes are `GUARD_ONLY`
  redirects, not captures.
- Fingerprint baselines are point-in-time: after ANY intentional UI change,
  re-capture before running `verify`, or every fix looks like a regression.
- `verify`/`capture` need BOTH servers; a stale/zombie process on :8000 from
  another project produces confusing auth failures — check what's listening.
- JWT access tokens expire (~5 min): per-role token generation + SPA nav
  keeps 500+ capture runs stable; do not revert to one-context-per-capture.
- Playwright browsers must be installed (`npx playwright install chromium`).
