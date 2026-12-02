#!/usr/bin/env node
// Read-only process hygiene report for this Windows box.
//
// Prints one JSON object and exits 0. It never kills, stops, restarts or signals
// any process; the only process it ever terminates is a powershell/netstat child
// it started itself, and only when that child blows its own timeout.
//
// Why this exists: `Get-CimInstance Win32_Process` and `wmic` hang under load
// here (no command lines, no parent PIDs), so orphaned dev servers could not be
// told apart from live MCP servers. Get-Process and netstat stay fast, so this
// script uses only those. See docs/agent-process-hygiene.md.

import { execFile } from "node:child_process";
import os from "node:os";

const POWERSHELL_TIMEOUT_MS = 20_000;
const NETSTAT_TIMEOUT_MS = 20_000;
const DEV_PORTS = [5173, 8000];
const NODE_COUNT_WARN = 8;
const NODE_TOTAL_MB_WARN = 2048;
const ORPHAN_AGE_MINUTES = 30;
const MAX_BUFFER = 8 * 1024 * 1024;

// One JSON object per line: an array of a single process would otherwise be
// re-serialised as an object by ConvertTo-Json on some hosts.
const PS_SCRIPT = [
  "$ErrorActionPreference='SilentlyContinue';",
  "foreach ($p in Get-Process) {",
  "$st = $null;",
  "try { $st = $p.StartTime.ToUniversalTime().ToString('o') } catch {}",
  "[pscustomobject]@{ name = $p.ProcessName; id = $p.Id; wsMb = [math]::Round($p.WorkingSet64 / 1MB, 1); startUtc = $st }",
  "| ConvertTo-Json -Compress",
  "}",
].join(" ");

function run(file, args, timeoutMs) {
  return new Promise((resolve) => {
    const child = execFile(
      file,
      args,
      { timeout: timeoutMs, maxBuffer: MAX_BUFFER, windowsHide: true },
      (error, stdout, stderr) => {
        if (error) {
          const timedOut = error.killed === true || Boolean(error.signal);
          const detail = timedOut
            ? `${file} did not finish within ${timeoutMs} ms (timed out)`
            : `${file} failed: ${error.message}`;
          const errOut = String(stderr ?? "").trim();
          resolve({
            ok: false,
            stdout: String(stdout ?? ""),
            error: errOut ? `${detail} | stderr: ${errOut.slice(0, 300)}` : detail,
          });
          return;
        }
        resolve({ ok: true, stdout: String(stdout ?? ""), error: null });
      },
    );
    // Close stdin at once. An open stdin pipe keeps Windows PowerShell waiting
    // for input after it has printed its output, so the child never exits.
    child.stdin?.end();
  });
}

function round(value, digits = 1) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function mb(bytes) {
  return round(bytes / (1024 * 1024));
}

function readProcesses(stdout) {
  const rows = [];
  const bad = [];
  for (const line of stdout.split(/\r?\n/)) {
    const text = line.trim();
    if (!text) continue;
    try {
      const row = JSON.parse(text);
      if (row && typeof row.id === "number") rows.push(row);
      else bad.push(text.slice(0, 120));
    } catch {
      bad.push(text.slice(0, 120));
    }
  }
  return { rows, bad };
}

function readNetstat(stdout) {
  const listeners = [];
  const bad = [];
  for (const line of stdout.split(/\r?\n/)) {
    const text = line.trim();
    if (!text) continue;
    const parts = text.split(/\s+/);
    // TCP <local> <foreign> <state> <pid>
    if (parts.length < 5) {
      if (/^TCP$/i.test(parts[0])) bad.push(text.slice(0, 120));
      continue;
    }
    const [proto, local, , state, pidText] = parts;
    if (!/^TCP$/i.test(proto)) continue;
    if (!/^LISTEN(ING)?$/i.test(state)) continue;
    const pid = Number.parseInt(pidText, 10);
    if (!Number.isInteger(pid)) {
      bad.push(text.slice(0, 120));
      continue;
    }
    const port = Number.parseInt(local.slice(local.lastIndexOf(":") + 1), 10);
    listeners.push({
      port: Number.isInteger(port) ? port : null,
      localAddress: local,
      pid,
    });
  }
  return { listeners, bad };
}

async function main() {
  const warnings = [];

  const ps = await run(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", PS_SCRIPT],
    POWERSHELL_TIMEOUT_MS,
  );

  let processRows = [];
  if (ps.ok) {
    const parsed = readProcesses(ps.stdout);
    processRows = parsed.rows;
    if (parsed.bad.length > 0) {
      warnings.push(
        `${parsed.bad.length} Get-Process line(s) could not be parsed; counts may be low. Sample: ${parsed.bad[0]}`,
      );
    }
  } else {
    warnings.push(
      `Process list unavailable (${ps.error}). Per-name counts and node warnings below are missing, not zero.`,
    );
  }

  const netstat = await run("netstat", ["-ano", "-p", "tcp"], NETSTAT_TIMEOUT_MS);
  let listeners = [];
  if (netstat.ok) {
    listeners = readNetstat(netstat.stdout).listeners;
  } else {
    warnings.push(
      `Listening sockets unavailable (${netstat.error}). The "owns no listening port" check was skipped.`,
    );
  }

  // (a) per process name: count + total working set
  const byName = new Map();
  for (const row of processRows) {
    const key = String(row.name ?? "").toLowerCase();
    if (!key) continue;
    const entry = byName.get(key) ?? { name: row.name, count: 0, workingSetMB: 0 };
    entry.count += 1;
    entry.workingSetMB += Number(row.wsMb) || 0;
    byName.set(key, entry);
  }
  const names = [...byName.values()]
    .map((entry) => ({
      name: entry.name,
      count: entry.count,
      workingSetMB: round(entry.workingSetMB),
    }))
    .sort((a, b) => b.workingSetMB - a.workingSetMB || b.count - a.count);

  // (b) dev servers
  const devListeners = listeners
    .filter((entry) => DEV_PORTS.includes(entry.port))
    .map((entry) => ({ port: entry.port, pid: entry.pid, localAddress: entry.localAddress }));
  const listeningPids = new Set(listeners.map((entry) => entry.pid));

  // (c) RAM from the OS, never WMI
  const totalMB = mb(os.totalmem());
  const freeMB = mb(os.freemem());
  const usedMB = round(totalMB - freeMB);

  // node.exe detail
  const now = Date.now();
  const nodeRows = processRows
    .filter((row) => /^node(\.exe)?$/i.test(String(row.name ?? "")))
    .map((row) => {
      const started = row.startUtc ? Date.parse(row.startUtc) : Number.NaN;
      const ageMinutes = Number.isFinite(started) ? round((now - started) / 60_000) : null;
      return {
        pid: row.id,
        workingSetMB: round(Number(row.wsMb) || 0),
        startUtc: row.startUtc ?? null,
        ageMinutes,
        ownsListeningPort: listeningPids.has(row.id),
      };
    })
    .sort((a, b) => (b.ageMinutes ?? -1) - (a.ageMinutes ?? -1));

  const nodeCount = nodeRows.length;
  const nodeTotalMB = round(nodeRows.reduce((sum, row) => sum + row.workingSetMB, 0));

  // (d) warnings — always candidates, never kill instructions
  if (nodeCount > NODE_COUNT_WARN) {
    warnings.push(
      `${nodeCount} node.exe processes are running (threshold ${NODE_COUNT_WARN}). Candidates for leftover vitest/vite/MCP servers, not proof: check ownsListeningPort and ageMinutes first, and stop only PIDs you started.`,
    );
  }
  if (nodeTotalMB > NODE_TOTAL_MB_WARN) {
    warnings.push(
      `node.exe working set totals ${nodeTotalMB} MB (threshold ${NODE_TOTAL_MB_WARN} MB). Memory pressure is a candidate cause of the WMI/Get-CimInstance hangs, not a confirmed one.`,
    );
  }
  if (netstat.ok) {
    for (const row of nodeRows) {
      if (row.ownsListeningPort) continue;
      if (row.ageMinutes === null || row.ageMinutes <= ORPHAN_AGE_MINUTES) continue;
      warnings.push(
        `node.exe PID ${row.pid} owns no listening port and started ${row.ageMinutes} min ago (threshold ${ORPHAN_AGE_MINUTES}). A candidate orphaned dev server or idle MCP server — confirm you started it before stopping it, and never stop it by image name.`,
      );
    }
  }

  const report = {
    generatedAt: new Date().toISOString(),
    host: {
      platform: process.platform,
      release: os.release(),
      cpuCount: os.cpus().length,
      node: process.version,
    },
    processes: {
      source: "Get-Process",
      ok: ps.ok,
      error: ps.error,
      totalCount: processRows.length,
      names,
    },
    devServers: {
      source: "netstat -ano -p tcp",
      ok: netstat.ok,
      error: netstat.error,
      watchedPorts: DEV_PORTS,
      listeners: devListeners,
      totalListeningSockets: listeners.length,
    },
    memory: {
      source: "os.freemem/os.totalmem",
      totalMB,
      freeMB,
      usedMB,
      usedPct: totalMB > 0 ? round((usedMB / totalMB) * 100) : null,
    },
    nodeProcesses: {
      count: nodeCount,
      totalWorkingSetMB: nodeTotalMB,
      processes: nodeRows,
    },
    warnings,
  };

  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

main()
  .catch((error) => {
    // A crash in the script must still be a readable JSON object and exit 0.
    process.stdout.write(
      `${JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          error: error instanceof Error ? error.message : String(error),
          warnings: ["proc-report itself failed; the report below is missing, not empty."],
        },
        null,
        2,
      )}\n`,
    );
  })
  .finally(() => {
    process.exitCode = 0;
  });
