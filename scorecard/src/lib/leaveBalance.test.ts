import { test } from 'node:test';
import assert from 'node:assert/strict';
import { balanceDelta, applyBalanceDelta } from './leaveBalance.ts';

const vac = (status: string, days = 10) =>
  ({ type: 'vacation', status, days }) as Parameters<typeof balanceDelta>[0];

test('approving a vacation takes its days from the balance', () => {
  assert.equal(balanceDelta(vac('pending'), 'approved'), -10);
});

test('reverting an approved vacation gives the days back', () => {
  assert.equal(balanceDelta(vac('approved'), 'pending'), 10);
});

test('no change when the status stays approved, and sick/recovery never move the balance', () => {
  assert.equal(balanceDelta(vac('approved'), 'approved'), 0);
  assert.equal(
    balanceDelta({ type: 'sick', status: 'pending', days: 3 } as Parameters<typeof balanceDelta>[0], 'approved'),
    0
  );
});

test('balance may go negative and is never clamped', () => {
  assert.equal(applyBalanceDelta(5, -10), -5);
});

test('approve then revert returns the original balance', () => {
  const after = applyBalanceDelta(5, balanceDelta(vac('pending'), 'approved'));
  const back = applyBalanceDelta(after, balanceDelta(vac('approved'), 'pending'));
  assert.equal(back, 5);
});
