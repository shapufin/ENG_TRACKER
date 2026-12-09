import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captureById, restoreById, restoreRemoved } from './undoById.ts';

type Row = { id: string; status: string; note: string };

test('undo restores only the captured ids and keeps later edits elsewhere', () => {
  const before: Row[] = [
    { id: 'a', status: 'pending', note: '' },
    { id: 'b', status: 'pending', note: '' },
  ];
  const snapshot = captureById(before, ['a']);

  // approve a, then edit b, then add c
  let current: Row[] = before.map((r) => (r.id === 'a' ? { ...r, status: 'approved' } : r));
  current = current.map((r) => (r.id === 'b' ? { ...r, note: 'edited later' } : r));
  current = [{ id: 'c', status: 'pending', note: '' }, ...current];

  const undone = restoreById(current, snapshot);

  assert.deepEqual(
    undone.find((r) => r.id === 'a'),
    { id: 'a', status: 'pending', note: '' }
  );
  assert.equal(undone.find((r) => r.id === 'b')?.note, 'edited later');
  assert.ok(undone.some((r) => r.id === 'c'));
  assert.equal(undone.length, 3);
});

test('restoreRemoved puts deleted rows back without dropping newer rows', () => {
  const removed: Row[] = [{ id: 'x', status: 'pending', note: '' }];
  const current: Row[] = [{ id: 'y', status: 'pending', note: 'added after delete' }];
  const restored = restoreRemoved(current, removed);
  assert.deepEqual(
    restored.map((r) => r.id),
    ['x', 'y']
  );
  assert.equal(restored[1].note, 'added after delete');
});

test('restoreRemoved does not duplicate a row already present', () => {
  const row: Row = { id: 'x', status: 'pending', note: '' };
  assert.equal(restoreRemoved([row], [row]).length, 1);
});
