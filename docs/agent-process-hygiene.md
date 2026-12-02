# Agent process hygiene (Windows dev box)

Rules for running agents, dev servers and tests on this machine. Written after the
2026-11-29 incident: 16 `node.exe` processes (~2.6 GB) started within six minutes,
plus 6 `GOAT.exe` windows (~1.5 GB). CPU hit 100%, and Windows WMI stopped
answering — `Get-CimInstance Win32_Process` and `wmic` both timed out, so command
lines and parent PIDs could not be read. Nobody could tell a leftover dev server
from a live MCP server, because the one tool that would have answered that was
the one that hung.

The fix is not a cleanup script. It is fewer processes, a known owner for each,
and a report that works when WMI does not.

## The report

```powershell
node scripts/proc-report.mjs
```

Read-only. Prints one JSON object: per-name process count and total working set
(`Get-Process`), listening sockets on 5173 and 8000 with their PIDs
(`netstat -ano`), free and total RAM (`os.*`), and a `warnings` array. It exits 0
even when a call times out, and it never stops anything.

Every warning is a *candidate*, not a verdict. "This PID owns no port and is 40
minutes old" means look at it, not kill it.

## Rules

**1. One test runner or dev server at a time.** At most one `vitest` and one
`vite` may run. Do not start a second `npm test` because the first "looks stuck";
check the port and the report first. Two suites on 16 cores do not finish in half
the time, they finish slower and push the box into the state above.

**2. Start dev servers with the maximum 2-hour background timeout, and record
their PIDs from netstat.** A short timeout does not stop the child — it orphans
it, and the orphan keeps the port and the RAM. After starting:

```powershell
netstat -ano | findstr ":5173 :8000"
```

Keep the PID and the port in the note. A server whose PID you cannot name is a
server you cannot safely stop.

**3. Stop only PIDs you started, found by port, never by image name.**
`Stop-Process -Name node` kills MCP servers serving every open agent session,
including the one you are working in. Resolve the PID from the port you own,
confirm it is the process you started, then stop that PID. If you did not start
it, do not stop it — say so and hand it back.

**4. Never use `Get-CimInstance` or `wmic` for process lookups here.** They hang
under load, and a hung lookup is what made the incident unreadable. Use
`Get-Process`, `netstat`, and `scripts/proc-report.mjs`.

**5. At most 2 delegated tasks at once, and no full test suite while a delegated
task runs.** Two is the GOAT `maxLanes` ceiling. A sub-agent running a suite plus
your own suite is the exact two-suites pattern rule 1 forbids, with no one
watching either.

**6. After an interrupted tool call, run the report before starting new work.**
A cancelled command can leave a `node`, `python` or `powershell` child holding a
port or a database lock. One report tells you whether the machine is clean;
guessing costs another failed run.

**6a. A timed-out shell command leaves its `powershell` child running.** On
2026-11-29 seven hung `Get-CimInstance` calls each left a `powershell.exe`
behind (about 80 MB each), and their parent shells were gone. Find them by start
time, after the report, and stop those PIDs only: `Get-Process powershell` shows
`StartTime`, and anything that started during your own failed calls is yours.

**7. GOAT restart is the reliable way to reap children — and it stops this
session's MCP servers.** Restarting GOAT clears the process tree it spawned. It
also drops the MCP servers this session depends on, so treat it as a last resort
and re-check the session afterwards. Prefer stopping the specific PID you own.

## Proposal, not applied: a vitest worker cap

Vitest defaults to one worker per core, so a suite on this 16-core box can spawn
16 workers, each holding a Node heap — a plausible second contributor to the
memory pressure in the incident. The proposed change, **not applied and not to
be applied without approval**, is to cap workers in `frontend/vite.config.ts`:

```ts
test: {
  poolOptions: { threads: { maxThreads: 4, minThreads: 1 } },
}
```

or per run, without editing config: `npx vitest run --maxWorkers=4`. It costs
wall-clock time on a healthy box and should be measured against the current
suite duration before anyone adopts it.

## Quick reference

```powershell
node scripts/proc-report.mjs          # what is running, what holds a port
netstat -ano | findstr ":5173"        # who owns the dev port
Get-Process -Id <pid> | Select-Object Id, ProcessName, StartTime
```

Nothing here authorises a kill. Ownership does.

## Known open issues (2026-11-29)

- **`scripts/proc-report.mjs` leaves one `powershell.exe` behind per run.** Closing
  stdin did not stop it. Until fixed, stop the powershell PIDs it leaves by start
  time, as rule 6a says. Each run of the report adds one.
- **Windows WMI is wedged (root cause found 2026-11-29).** Django imports pandas,
  pandas calls Python's `platform.uname()`, and on Windows that asks WMI for the
  machine name. With WMI stuck, every `manage.py` start blocks, and `tasklist` and
  `Get-CimInstance` hang for the same reason. Evidence: the stack dump in
  `docs/handover/2026-11-29-team-overview-parity.md`. The fix is an elevated
  `Restart-Service winmgmt -Force`, or a reboot. It is the owner's call.
- **Full frontend suite timeouts under load.** Source-scanning tests
  (`noReplacementChar`, `selectionKeyContract`) and the Team page test hit the 5 s
  default when the machine is busy. Re-run them alone before calling them failures.
- **Memory limit.** GOAT's `agentMemoryLimitGiB` setting is the machine's agent
  memory limit. It is a person's setting, so it is recommended here, not changed.
