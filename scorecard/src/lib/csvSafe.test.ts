import { test } from 'node:test';
import assert from 'node:assert/strict';
import { csvCell } from './csvSafe.ts';

test('formula-leading text is prefixed so spreadsheets do not run it', () => {
  assert.equal(csvCell('=SUM(1)'), "'=SUM(1)");
  assert.equal(csvCell('+1'), "'+1");
  assert.equal(csvCell('-x'), "'-x");
  assert.equal(csvCell('@cmd'), "'@cmd");
  assert.equal(csvCell('\tcmd'), "'\tcmd");
});

test('formula guard runs before quoting', () => {
  assert.equal(csvCell('=A1,b'), `"'=A1,b"`);
});

test('commas, quotes and newlines are quoted and quotes doubled', () => {
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('line1\nline2'), '"line1\nline2"');
});

test('plain text and numbers pass through unchanged', () => {
  assert.equal(csvCell('Andrea Negro'), 'Andrea Negro');
  assert.equal(csvCell(12), '12');
  assert.equal(csvCell(-3), '-3');
  assert.equal(csvCell(undefined), '');
  assert.equal(csvCell(null), '');
});
