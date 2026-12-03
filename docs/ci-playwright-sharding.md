# Fast Playwright CI — sharding + container recipe

Reusable pattern for cutting a slow serial Playwright CI job (≈30+ min) down
to ≈10–15 min wall-clock. Applied in `.github/workflows/ci.yml` (job `e2e`).

## The problem

A Playwright job that runs one spec file after another on a single runner is
slow for two stacked reasons:

1. **Serial workers.** When the suite shares one database file (e.g. SQLite),
   parallel workers hit "database is locked", forcing `workers: 1`.
2. **Setup overhead.** `playwright install --with-deps` downloads browsers AND
   apt-installs OS deps on every run (~3–5 min), even when nothing changed.

## The fix (three independent levers)

### 1. Shard across jobs — the big win

Playwright shards by *test*, not by worker, so each shard job gets its own
runner, its own checkout, and its own database. The SQLite lock constraint
only applies *within* one job.

```yaml
e2e:
  name: E2E (Playwright, shard ${{ matrix.shard }}/4)
  runs-on: ubuntu-latest
  timeout-minutes: 30
  strategy:
    fail-fast: false          # one flaky shard must not cancel the others
    matrix:
      shard: [1, 2, 3, 4]
  # ...same env/steps as before...
  - name: Playwright tests
    run: npx playwright test --project=chromium --shard=${{ matrix.shard }}/4
```

- `--shard=i/N` splits the suite deterministically; every test runs exactly once.
- Shard count ≈ `ceil(total_test_minutes / target_minutes)`. 4 is a good default
  for ~25–30 min suites; each shard pays the same setup cost in parallel, so
  wall time ≈ setup + suite/N, not suite/N alone.
- Give each shard's report artifact a unique name:
  `playwright-report-shard-${{ matrix.shard }}`.

### 2. Playwright container image — kills the install step

`mcr.microsoft.com/playwright` images ship browsers + all OS deps preinstalled.

```yaml
    container:
      image: mcr.microsoft.com/playwright:v1.62.1-noble   # match package-lock!
```

- Tag = `<playwright-version>-<distro>` (`noble` = Ubuntu 24.04). Check the
  resolved version in `frontend/package-lock.json`, not `package.json` ranges.
- Inside the container, Node is already present — you can drop
  `actions/setup-node` and `npx playwright install --with-deps` entirely.
- Python projects: `setup-python` + `pip install` still work inside the
  container (noble ships Python 3.12).
- Bump the tag whenever `@playwright/test` is upgraded, or browser binaries
  will mismatch the driver.
- **Gotcha:** `actions/setup-python` inside a job container is fragile —
  three separate failures seen in practice:
  1. `cache:` probes `lsb_release` (missing) then spawns
     `/__t/.../bin/pip` which doesn't exist yet (`ENOENT`) → drop
     `cache:`/`cache-dependency-path` entirely.
  2. The standalone CPython links system OpenSSL; minimal images lack
     `libssl3t64` → `ssl module is unavailable`, pip can't reach PyPI →
     `apt-get install -y libssl3t64 ca-certificates` before setup-python.
  3. Bare `pip` isn't on PATH in the toolcache layout → use
     `python -m pip` everywhere.
  Working recipe: apt install `lsb-release libssl3t64 ca-certificates` →
  setup-python (no cache) → `python -m pip install`. Cost: deps install
  uncached (~1–2 min, paid in parallel per shard). If this keeps fighting,
  the escape hatch is skipping setup-python and using the image's system
  Python + `python3 -m venv` (noble ships 3.12).

### 3. One CI retry, not two

```ts
retries: process.env.CI ? 1 : 0,
```

Retries absorb flakes; each retry re-pays the full test timeout. Two retries
tripled the cost of the flake that motivated this change. One is enough signal;
a test that fails twice is a real failure.

## What NOT to do

- **Don't parallelize workers against one SQLite DB** — "database is locked"
  500s. Sharding works because each job has its own DB file.
- **Don't path-filter specs** ("only run tests for changed files") when specs
  share seeded fixtures — ordering dependencies make subsets flaky.
- **Don't mark the job `continue-on-error`** unless the team accepts a red-X
  habit; it hides real regressions behind noise.

## Expected result

| | Before | After |
|---|---|---|
| Wall clock | ~35 min | ~12–15 min |
| Runners used | 1 | 4 (parallel) |
| Flake cost | 3 × 90 s timeout | 2 × 90 s timeout |
