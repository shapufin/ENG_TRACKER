import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SLA_RISK_PCT, SLA_TARGET_PCT, slaBand } from './slaBands.ts';

test('one canonical target and risk floor', () => {
  assert.equal(SLA_TARGET_PCT, 94);
  assert.equal(SLA_RISK_PCT, 88);
});

test('on target at 94 and above', () => {
  assert.equal(slaBand(94), 'on-target');
  assert.equal(slaBand(100), 'on-target');
});

test('watch from 88 up to but not including 94', () => {
  assert.equal(slaBand(93.9), 'watch');
  assert.equal(slaBand(88), 'watch');
});

test('risk below 88', () => {
  assert.equal(slaBand(87.9), 'risk');
});

test('no data stays none', () => {
  assert.equal(slaBand(null), 'none');
});
