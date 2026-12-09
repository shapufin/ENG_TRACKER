import { test } from 'node:test';
import assert from 'node:assert/strict';
import { oneOnOneCompliance } from './scorecardRules.ts';

const member = (met: boolean) =>
  ({ oneOnOneMetThisMonth: met }) as unknown as Parameters<typeof oneOnOneCompliance>[0][number];

test('six of seven met with one excused is 6 of 6, not 5 of 6', () => {
  const members = [true, true, true, true, true, true, false].map(member);
  const r = oneOnOneCompliance(members);
  assert.equal(r.due, 6);
  assert.equal(r.met, 6);
  assert.equal(r.pct, 100);
});

test('five of seven met is 5 of 6', () => {
  const members = [true, true, true, true, true, false, false].map(member);
  const r = oneOnOneCompliance(members);
  assert.equal(r.met, 5);
  assert.equal(r.due, 6);
  assert.ok(Math.abs(r.pct - 83.333) < 0.01);
});

test('nobody met is 0', () => {
  const r = oneOnOneCompliance([false, false, false].map(member));
  assert.equal(r.met, 0);
  assert.equal(r.pct, 0);
});

test('met never exceeds due', () => {
  const r = oneOnOneCompliance([true, true].map(member));
  assert.equal(r.due, 1);
  assert.equal(r.met, 1);
});
