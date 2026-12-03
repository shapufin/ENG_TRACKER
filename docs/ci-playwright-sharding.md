# Fast E2E CI — sharding + container recipe (any stack)

Reusable pattern for cutting a slow serial browser-E2E CI job (≈30+ min) down
to ≈10–15 min wall-clock. The levers are framework-agnostic; only the
"stack setup inside the container" part changes per project.

Works for Playwright (primary), and the same sharding idea applies to
Cypress (`cypress run --parallel`), Selenium Grid splits, or any runner that
accepts a shard index.

## The problem

A browser-E2E job that runs specs one after another on a single runner is slow
for two stacked reasons:

1. **Serial workers.** When the suite shares one database file (SQLite, a dev
   server with in-memory state, a single seeded tenant), parallel workers
   collide — "database is locked", port fights, fixture races — forcing
   `workers: 1` / `parallel: false`.
2. **Setup overhead.** `playwright install --with-deps` (or the equivalent
   browser+OS-deps bootstrap) downloads hundreds of MB on every run (~3–5 min),
   even when nothing changed.

## The fix (three independent levers)

### 1. Shard across jobs — the big win

Playwright shards by *test*, not by worker, so each shard job gets its own
runner, its own checkout, and its own database/dev-server instance. Whatever
resource forced serial workers inside one job is per-job — shards don't share
it.

```yaml
e2e:
  name: E2E (shard ${{ matrix.shard }}/4)
  runs-on: ubuntu-latest
  timeout-minutes: 30
  strategy:
    fail-fast: false            # one flaky shard must not cancel the others
    matrix:
      shard: [1, 2, 3, 4]
  # ...same env/steps as before, plus --shard below...
  - name: Tests
    run: npx playwright test --shard=${{ matrix.shard }}/4
```

- `--shard=i/N` splits the suite deterministically; every test runs exactly
  once across the matrix. Other runners have equivalents:
  Cypress Cloud/GitHub Actions parallel, `pytest-split`, etc.
- Shard count ≈ `ceil(total_test_minutes / target_minutes)`. 4 is a good
  default for ~25–30 min suites; each shard pays the same setup cost in
  parallel, so wall time ≈ setup + suite/N, not suite/N alone.
- Give each shard's report artifact a unique name:
  `report-shard-${{ matrix.shard }}`.
- **Keep the job name stable** if branch protection requires a specific check
  name — either keep one name per shard consistently, or add a tiny
  "E2E result" aggregator job that `needs:` all shards.

### 2. Browser container image — kills the install step

Vendor-published images ship browsers + OS deps preinstalled:

| Stack | Image |
|---|---|
| Playwright | `mcr.microsoft.com/playwright:v<ver>-noble` |
| Cypress | `cypress/browsers:node-22.13.0-chrome-131.0.6778.85-1-ff-132.0.1-edge-131.0.2903.70-1` (pin all versions!) |
| Selenium | `selenium/standalone-chromium` (usually overkill for CI) |

```yaml
    container:
      image: mcr.microsoft.com/playwright:v1.62.1-noble   # match lockfile!
```

- Tag = `<tool-version>-<distro>`. Check the *resolved* version in your
  lockfile (`package-lock.json`, `yarn.lock`), not semver ranges in
  `package.json`.
- Inside the container, the runtime (Node, browsers) is already present — you
  can often drop `actions/setup-node` and the browser-install step entirely.
- Bump the image tag whenever the browser tool is upgraded, or driver/browser
  binaries will mismatch.

#### Stack setup inside the container — the part that varies

Job containers run your steps inside the image, so language toolchains must be
provided by the image or installed via the package manager. What bit us, per
stack:

**Python (Django/Flask/FastAPI) — hardest, three real failures:**

1. `actions/setup-python` with `cache:` probes `lsb_release` (missing on
   minimal images) then spawns `<toolcache>/bin/pip`, which doesn't exist in
   the container layout (`ENOENT`) → **drop `cache:`/`cache-dependency-path`**.
2. setup-python's standalone CPython links *system* OpenSSL; minimal images
   lack the right `libssl` → `ssl module is unavailable`, pip can't reach
   PyPI even after `apt install libssl3t64` → **don't fight it**.
3. **Working recipe:** use the image's system Python (noble ships 3.12) in a
   venv:

   ```yaml
   - run: apt-get update && apt-get install -y python3.12-venv
   - run: |
       python3 -m venv /opt/e2e-venv
       /opt/e2e-venv/bin/python -m pip install -r requirements.txt
   # later steps: /opt/e2e-venv/bin/python manage.py ...
   # and export PATH="/opt/e2e-venv/bin:$PATH" before the test step so
   # spawned dev servers / global-setup hooks resolve `python`.
   ```

**Node-only frontends:** usually zero extra work — the image's Node runs
`npm ci`/`npx` directly. If you need a different Node than the image ships,
`actions/setup-node` still works inside containers (it installs to the
mounted toolcache); just drop `cache:` if it probes missing tools.

**.NET:** use an image that already has the SDK
(`mcr.microsoft.com/dotnet/sdk:8.0` won't have browsers — pair it with a
Playwright step or pick a combined base), or keep `runs-on` bare metal and
cache the browser install instead.

**Java/Kotlin:** Maven/Gradle images exist; Playwright Java binds to the same
browser binaries — use the Playwright container and install the JDK via apt if
absent.

**General rule:** if a `setup-*` action fails inside a container with
"executable not found"/`ENOENT`/`ssl module unavailable`, the image is missing
a system dependency the action assumes — either apt-install it or bypass the
action and use the toolchain the image already ships.

### 3. One CI retry, not two

```ts
retries: process.env.CI ? 1 : 0,   // Playwright
// Cypress: retries: { runMode: 1, openMode: 0 }
```

Retries absorb flakes; each retry re-pays the full test timeout. Two retries
tripled the cost of a single flake. One is enough signal; a test that fails
twice is a real failure.

## What NOT to do

- **Don't parallelize workers against one shared database file** — "database
  is locked" 500s. Sharding works because each job has its own DB.
- **Don't path-filter specs** ("only run tests for changed files") when specs
  share seeded fixtures — ordering dependencies make subsets flaky.
- **Don't mark the job `continue-on-error`** unless the team accepts a red-X
  habit; it hides real regressions behind noise.
- **Don't cache browser downloads AND use the container** — pick one; the
  container already has them.

## Expected result

| | Before | After |
|---|---|---|
| Wall clock | ~35 min | ~12–15 min |
| Runners used | 1 | N (parallel) |
| Browser install | every run (~4 min) | baked into image |
| Flake cost | 3 × timeout | 2 × timeout |

## Copy-paste checklist for a new project

1. Count e2e specs / estimate suite minutes → pick shard count N.
2. Convert the e2e job to `strategy.matrix.shard: [1..N]` + `fail-fast: false`.
3. Add `--shard=${{ matrix.shard }}/N` (or stack equivalent) to the test step.
4. Swap `runs-on` job for the vendor container image matching your lockfile.
5. Inside the container: verify the language toolchain works (see stack notes);
   remove now-redundant setup/install steps.
6. Unique artifact name per shard.
7. Set CI retries to 1.
8. First run will expose container-specific gaps — expect 1–3 iterations on
   toolchain setup (that's normal; each failure names the missing piece).
