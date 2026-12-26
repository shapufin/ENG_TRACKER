# New machine setup (Windows, Linux)

From an empty PC to a running app: this repository plus the private backup zip. The repository is **public**: never
commit anything from the backup.

## Linux (Arch / Omarchy)

The sections below are written for Windows. On Linux, `py -3.14` means `venv/bin/python` everywhere (also in
`CLAUDE.md`), because the system Python refuses `pip install`.

```bash
python3.14 -m venv venv
venv/bin/pip install -q -r requirements.txt -r requirements-dev.txt
(cd frontend && npm ci && npx playwright install chromium)
venv/bin/python manage.py migrate && venv/bin/python manage.py check
uv tool install graphifyy && graphify update . && graphify hook install
```

In a restored `.claude/settings.json`, replace the PowerShell router with
`sh "$CLAUDE_PROJECT_DIR/.claude/hooks/context-router.sh"`, `python` with
`"$CLAUDE_PROJECT_DIR/venv/bin/python"`, and the path to `graphify.EXE` with the output of `command -v graphify`.

## 1. Install

| Tool | Version | Note |
| - | - | - |
| Python | 3.14 (dev), with the `py` launcher | CI and the production image use 3.12. Plain `python` may be another version, so every command says `py -3.14` |
| Node.js | 22 or newer, with npm | CI uses 22; 24.15 was used here |
| Git for Windows | any current | Includes Git Bash, which the hooks need |
| GitHub CLI (`gh`) | any current | Pull requests; `gh auth login` |
| `uv` | any current | Installs graphify |
| Docker Desktop | optional | Production-like stack, PostgreSQL 16, Gotenberg 8 |
| Claude Code, GOAT, `rtk`, trace-mcp | optional | Agent tools; their settings are in the backup, not here |

Packages are pinned in `requirements.txt`, `requirements-dev.txt` (Ruff), `requirements-production.txt` (production and CI
only) and `frontend/package-lock.json`. Do not add `/package-lock.json` in the root: it is ignored.

## 2. Clone and install packages

```powershell
git clone https://github.com/shapufin/ENG_TRACKER.git Engineering_tracker
cd Engineering_tracker
py -3.14 -m pip install -q -r requirements.txt -r requirements-dev.txt
cd frontend; npm ci; npx playwright install chromium; cd ..
```

`py -3.14` uses the system Python 3.14 even when a virtual environment is active, so the packages must be there. If you
prefer an environment (`py -3.14 -m venv venv`), run its own interpreter in every command: `venv\Scripts\python.exe`.

Check out the same folder name and place as before if you can: the agent memory folder and the paths in the restored
`.claude\settings.json` contain the full path.

## 3. Restore from the backup

Copy these into the repository root **before** the first start. All are ignored by git.

| Item | Why | Without it |
| - | - | - |
| `db.sqlite3` | The development data | Empty database: `migrate`, then `createsuperuser` |
| `media/` | Uploaded files the database points to | Broken attachments |
| `.vapid_keys.json` | Web Push keys | A new pair is made and every device must subscribe again |
| `.env`, if you had one | Local overrides, `SECRET_KEY` | Not needed for development |

If the old PC set `SECRET_KEY` or `MFA_ENCRYPTION_KEYS`, set the same values: two-factor secrets and Site Backup archives
are encrypted with keys that come from them. With the default development key nothing is needed.
Passkeys work again only on the same hostname (`localhost`).

Then see [What is not in git](#7-what-is-not-in-git) for the agent folders.

## 4. Environment variables

Development needs none. Names only; meanings are in `.env.example`, `config/settings.py` and
`docs/deploy/production-runbook.md`.

- **Core:** `DEBUG`, `SECRET_KEY`, `ALLOWED_HOSTS`, `FRONTEND_URL`, `CACHE_VERSION`, `USE_REDIS`, `REDIS_URL`, `REDIS_PASSWORD`
- **Database (production):** `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_PORT`, `DB_SSL_MODE`, `DB_CONN_MAX_AGE`,
  `DB_CONNECT_TIMEOUT`, `DB_LOCK_TIMEOUT_MS`
- **Encryption and sign-in:** `MFA_ENCRYPTION_KEYS`, `MFA_ISSUER`, `BACKUP_ENCRYPTION_KEYS`, `WEBAUTHN_RP_ID`,
  `WEBAUTHN_RP_NAME`, `WEBAUTHN_ORIGINS`, `PHONE_APPROVAL_ENABLED`
- **Push:** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `VAPID_KEYS_FILE`, `PUSH_ENDPOINT_EXTRA_HOSTS`
- **Mail:** `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`, `EMAIL_USE_TLS`, `EMAIL_TIMEOUT`,
  `DEFAULT_FROM_EMAIL`
- **PDF and exports:** `PDF_RENDERER_URL`, `PDF_RENDER_ORIGIN`, `PDF_RENDER_TIMEOUT_SECONDS`,
  `PDF_BATCH_RENDER_TIMEOUT_SECONDS`, `PDF_RENDER_RETRIES`, `EXPORT_ROOT`, `EXPORT_RENDER_CONCURRENCY`,
  `EXPORT_TICKET_MAX_AGE`, `EXPORT_SYSTEM_TICKET_MAX_AGE`, `SNAPSHOT_ROOT`
- **Office editor:** `ONLYOFFICE_DOCUMENT_SERVER_URL`, `ONLYOFFICE_JWT_SECRET`, `ONLYOFFICE_ORIGIN`
- **First superuser (Docker):** `DJANGO_SUPERUSER_USERNAME`, `DJANGO_SUPERUSER_EMAIL`, `DJANGO_SUPERUSER_PASSWORD`
- **Docker only:** `FRONTEND_PORT`, `GUNICORN_WORKERS`, `RUN_MIGRATIONS`, `BACKUP_INTERVAL_SECONDS`, `BACKUP_RETENTION`,
  `INGRESS_REAL_IP_HEADER`, `INGRESS_TRUSTED_CIDR`
- **Tests and frontend:** `E2E_SQLITE_PATH`, `DJANGO_SETTINGS_MODULE`, `VITE_API_URL`

## 5. Migrate, check, run

```powershell
py -3.14 manage.py migrate
py -3.14 manage.py showmigrations tl_scorecard    # no "[ ]"
py -3.14 manage.py check
py -3.14 manage.py runserver                      # first terminal, port 8000
cd frontend; npm run dev                          # second terminal, port 5173
```

- On an empty database plugins start disabled: enable them under Admin, Plugins, then restart the backend. The restored
  database keeps its own state.
- PDF exports need a renderer on port 3000: `node scripts/dev_pdf_renderer.mjs` (no Docker), or Gotenberg.
- Check by hand: sign in, open TL Scorecard, Meetings, and one page with an attachment.

## 6. Tests

```powershell
py -3.14 manage.py test apps.permissions          # one app; without a name: everything
py -3.14 manage.py makemigrations --check
py -3.14 -m ruff check apps core config plugins
node scripts/check_agent_docs.mjs
cd frontend; npx vitest run src/lib; npx tsc -b --noEmit; npm run lint; npm run build
```

**Browser tests** use their own database, `db.e2e.sqlite3`; never seed `db.sqlite3`. Playwright calls plain `python`, so put a
folder with a `python.cmd` holding `@py -3.14 %*` first on `PATH`. For a full run delete `db.e2e.sqlite3` first.

```powershell
$env:DJANGO_SETTINGS_MODULE = "config.settings_e2e"
py -3.14 manage.py prepare_e2e_db                 # before any server starts
cd frontend; npx playwright test --project=chromium --workers=1
Remove-Item Env:DJANGO_SETTINGS_MODULE
```

CI (`.github/workflows/ci.yml`) runs the same on Python 3.12, Node 22 and PostgreSQL 16, with the audits in
`frontend/scripts/`, four Playwright shards, the Docker build and the security scans.

## 7. What is not in git

A clone has none of this. **Backup** means: gone for good when the disk is formatted without it.

| Item | Needed? |
| - | - |
| `db.sqlite3`, `media/`, `.vapid_keys.json`, any `.env` | **Backup** |
| `.devin/` (plans, session archives, older context notes) | **Backup.** The still-true notes are tracked in `docs/context/` |
| `.claude/` (`settings.json`, `settings.local.json`, `launch.json`, `hooks/`, `skills/`), `.agents/`, `.codex/`, `.opencode/`, `opencode.json` | **Backup**, without `worktrees/`, `tmp/`, `autoharness/` and `node_modules/` |
| User profile: `.claude\CLAUDE.md`, `RTK.md`, `settings.json`, `skills\`, `agents\`, `hooks\`, `plugins\`, and `projects\<this repo>\memory\` | **Backup.** The memory folder is named after the full path of the repository |
| GOAT data folder (`.goat` in the user profile), if you want the old threads | **Backup** |
| Mockups and Word templates in the root (`PM_MOCKUp-UPDATED/`, the two `Template` files), `Design System.md` | **Backup** |
| `*.xlsx`, `*.csv` in the root, `migration/` | **Backup, private:** may hold real employee data |
| Local git stash and hooks (`.git/`) | **Backup** only for the stash; a clone does not carry it |
| `node_modules/`, `venv/`, `graphify-out/`, `frontend/dist/`, `logs/`, `db.e2e.sqlite3`, caches, screenshots | No: rebuilt |

Sign in again to GitHub, Claude Code, Docker and any MCP server. Keep passwords and keys in the password manager.

### Agent hooks

`CLAUDE.md` names hooks that a clone does not have. The app works without them.

- **`.claude/hooks/context-router.ps1`** (session start) and the after-edit checks come from `.claude/settings.json` in the
  backup. That file holds full paths, also to `graphify.exe`: correct them, or every tool call reports a hook error.
- If the router script and `CLAUDE.md` differ, `CLAUDE.md` wins.
- **Git hooks** live in `.git/hooks/` and never come with a clone. Install graphify and its hooks again:

```powershell
uv tool install graphifyy
graphify update .
graphify hook install
```

- The **pre-commit** check is not part of graphify. Create `.git\hooks\pre-commit` with these lines; CI runs it anyway:

```sh
#!/bin/sh
node scripts/check_agent_docs.mjs || exit 1
```

## 8. Known traps

- **`manage.py` hangs at the start:** Windows WMI is stuck (pandas asks it for the platform). Restart the service as
  administrator, `Restart-Service winmgmt -Force`, or reboot. Do not use `Get-CimInstance` or `wmic`.
- **`python` is the wrong version:** 3.11 with Django 5 hides Django 6 differences. Always `py -3.14`.
- **`no such column`:** a migration was not applied. Run `migrate` after every pull or branch change.
- **A plugin is missing for every role (`plugins.E001`):** a package is missing in the Python that serves the app.
- **"Outdated optimize dep" in the browser:** `npx vite --force`.
- **Disk space:** tests, builds, `node_modules/` and `graphify-out/` (over 700 MB) need several free GB. Check before a full run.
- **Too many `node` processes:** one test runner and one dev server at a time; `node scripts/proc-report.mjs`,
  `docs/agent-process-hygiene.md`.
- **Line endings:** `.gitattributes` decides; do not turn on an editor-wide conversion.
