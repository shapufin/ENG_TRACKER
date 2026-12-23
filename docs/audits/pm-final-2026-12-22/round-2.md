# PM integration final audit, round 2 (2026-12-23)

All findings of round 1 (F1-F9, G1-G7) are fixed; see plan phases P1-P9 in `docs/superpowers/plans/2026-12-22-pm-full-mockup-parity.md`.

**Senior reviews.** Gemini Carbon on P1-P9: changes needed, fixed in `f172646d` and `1a58db8d`. Claude Opus 5.5 on `b2d03e2e..33a307e9` (Carbon had no quota left): APPROVE, 1 medium and 3 low. Fixed after it: tickets without SLA information are now counted beside the breaches, the last full month is compared with the month before, "unknownd" wording. These last fixes were tested but not reviewed again.

**Found by comparing the app with the mockup side by side, fixed:** decisions table collapsed in the leave drawer; Performance page failed for a PM; scorecard Records column cut off; idle signal counted flags instead of people; leave timeline cut off the last days and repeated people; SLA chart axis label off its line; ticket periods, skill bars, record colours and the overtime export menu were missing.

**Tests**
- Frontend: 5,302/5,302 run alone; TypeScript, ESLint, build, table and control audits pass; surface audit has 6 older micro-text warnings.
- Backend: 6,052 run in three parallel parts. 7 errors, all `MemoryError` from running the parts together; their modules pass alone (90/90). 1 failure, the throttle test that `settings_e2e` disables; passes under default settings (9/9). After the last server change `plugins.ticket_kpi` and the PM scorecard API were rerun: 481 OK.
- Live on test data: figures equal the API, exports equal their rows, no wages or private notes in the workbooks, no horizontal overflow at 390 px (light, dark), 1280 and 1440 px, clean console. The last review fixes were not clicked again in the browser.

**Differences from the mockup, on purpose:** open overtime months stay visible as Provisional (ruling); no ticket volume by client (uploaded tickets have no client link); no count badge on Team availability; no year pack or simulated finalization.

**Left as is:** the overtime hours split can say Unavailable for a month without banded rules that payroll itself would accept; it affects only that display.

**Not run:** PostgreSQL-only concurrency tests (CI, after a push); switching off each plugin one by one in the browser.
