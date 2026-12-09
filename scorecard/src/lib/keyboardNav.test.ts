import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isActivationKey, nextIndex } from './keyboardNav.ts';

test('arrow keys move through a tab list and wrap at the ends', () => {
  assert.equal(nextIndex(0, 'ArrowRight', 4), 1);
  assert.equal(nextIndex(3, 'ArrowRight', 4), 0);
  assert.equal(nextIndex(0, 'ArrowLeft', 4), 3);
  assert.equal(nextIndex(2, 'ArrowDown', 4), 3);
});

test('Home and End jump to the first and last item', () => {
  assert.equal(nextIndex(2, 'Home', 4), 0);
  assert.equal(nextIndex(1, 'End', 4), 3);
});

test('other keys do not move focus', () => {
  assert.equal(nextIndex(1, 'a', 4), null);
  assert.equal(nextIndex(1, 'Tab', 4), null);
});

test('Enter and Space activate a row or control', () => {
  assert.equal(isActivationKey('Enter'), true);
  assert.equal(isActivationKey(' '), true);
  assert.equal(isActivationKey('Escape'), false);
});
