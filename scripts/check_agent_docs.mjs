#!/usr/bin/env node
/**
 * Guardrail against agent-instruction token bloat and unsafe graphify rules.
 *
 * Enforces:
 * 1. AGENTS.md stays lean (<= 15,000 bytes, <= 240 lines) so always-on prompts
 *    do not accumulate session logs.
 * 2. Agent rule files do not tell agents to read GRAPH_REPORT.md or graph.json,
 *    and do not recommend the unsupported `graphify impact` subcommand.
 * 3. Token-budgeted graphify usage (`--budget 2000`, `graphify explain`) stays
 *    documented in AGENTS.md and .agents/rules/graphify.md.
 */

import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const errors = [];

function readIfExists(relPath) {
  const full = path.join(root, relPath);
  if (!fs.existsSync(full)) return null;
  return fs.readFileSync(full, 'utf8');
}

// 1. AGENTS.md and CLAUDE.md size & line caps
const agents = readIfExists('AGENTS.md');
if (agents === null) {
  errors.push('AGENTS.md is missing');
} else {
  const bytes = Buffer.byteLength(agents, 'utf8');
  const lines = agents.split(/\r?\n/).length;
  if (bytes > 15000) {
    errors.push(
      `AGENTS.md is ${bytes} bytes (limit: 15,000). Move dated session notes to .devin/tracking/ or docs/.`,
    );
  }
  if (lines > 240) {
    errors.push(
      `AGENTS.md is ${lines} lines (limit: 240). Move dated session notes to .devin/tracking/ or docs/.`,
    );
  }
}

const claude = readIfExists('CLAUDE.md');
if (claude !== null) {
  const bytes = Buffer.byteLength(claude, 'utf8');
  if (bytes > 40000) {
    errors.push(
      `CLAUDE.md is ${bytes} bytes (limit: 40,000). Keep invariants concise and archive full details to docs/archive/.`,
    );
  }
}

// 2. Check rule files for GRAPH_REPORT.md orientation or unsupported `graphify impact`
const ruleFiles = [
  'AGENTS.md',
  'CLAUDE.md',
  '.agents/rules/graphify.md',
  '.devin/rules/CONTEXT.md',
];

for (const relPath of ruleFiles) {
  const content = readIfExists(relPath);
  if (content === null) continue; // .devin/ is gitignored in fresh clones

  const fileLines = content.split(/\r?\n/);
  fileLines.forEach((line, idx) => {
    const lineNo = idx + 1;
    if (/GRAPH_REPORT\.md/i.test(line)) {
      const isProhibition =
        /\b(never|do not|don't|forbid|forbids|avoid|not)\b/i.test(line);
      if (!isProhibition) {
        errors.push(
          `${relPath}:${lineNo} references GRAPH_REPORT.md without forbidding it.`,
        );
      }
    }
    if (/graphify\s+impact\b/i.test(line)) {
      const isWarning =
        /\b(not|does not exist|unsupported|never|forbid|forbids)\b/i.test(line);
      if (!isWarning) {
        errors.push(
          `${relPath}:${lineNo} recommends unsupported 'graphify impact' CLI command.`,
        );
      }
    }
  });
}

// 3. Ensure budgeted graphify guidance stays present. AGENTS.md is tracked and
// required; .agents/ is gitignored, so its rule file is checked only when present.
for (const reqPath of ['AGENTS.md', '.agents/rules/graphify.md']) {
  const content = readIfExists(reqPath);
  if (content === null) {
    if (reqPath === 'AGENTS.md') errors.push(`${reqPath} is missing`);
    continue;
  }
  if (!content.includes('--budget 2000')) {
    errors.push(`${reqPath} must document 'graphify query ... --budget 2000'.`);
  }
  if (!content.includes('graphify explain')) {
    errors.push(`${reqPath} must document 'graphify explain'.`);
  }
}

if (errors.length > 0) {
  console.error('Agent docs hygiene check FAILED:');
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

const agentsBytes = Buffer.byteLength(agents, 'utf8');
const agentsLines = agents.split(/\r?\n/).length;
console.log(
  `Agent docs hygiene check PASS (AGENTS.md: ${agentsBytes} bytes / ${agentsLines} lines).`,
);
