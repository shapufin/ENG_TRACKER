import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyText } from './copyText.ts';

test('resolves true when the clipboard write succeeds', async () => {
  let written = '';
  const clip = { writeText: async (t: string) => { written = t; } };
  assert.equal(await copyText('OT-2026-101', clip), true);
  assert.equal(written, 'OT-2026-101');
});

test('resolves false when the clipboard write is rejected', async () => {
  const clip = { writeText: async () => { throw new Error('denied'); } };
  assert.equal(await copyText('OT-2026-101', clip), false);
});

test('resolves false when no clipboard is available', async () => {
  assert.equal(await copyText('x', undefined), false);
});
