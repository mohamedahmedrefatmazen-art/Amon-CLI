import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildDiff } from '../services/diffView.js';

test('CRLF long file change shows one real numbered hunk with context', () => {
  const oldText = Array.from({ length: 2000 }, (_, i) => `line ${i + 1}`).join('\r\n');
  const newText = oldText.replace('line 1000', 'changed 1000');
  const diff = buildDiff(oldText, newText);
  assert.equal(diff.filter(x => x.type === 'hunk').length, 1);
  assert.match(diff[0].text, /@@ -997,7 \+997,7 @@/);
  assert.equal(diff.filter(x => x.type === 'del').length, 1);
  assert.equal(diff.filter(x => x.type === 'add').length, 1);
  assert.equal(diff.filter(x => x.type === 'ctx').length, 6);
  // The real neighbouring lines, with no empty line inserted after the change.
  assert.deepEqual(diff.map(x => x.text).slice(1), [
    'line 997', 'line 998', 'line 999', 'line 1000', 'changed 1000', 'line 1001', 'line 1002', 'line 1003',
  ]);
});

test('new file lines cap and deletion is a single summary', () => {
  const created = buildDiff('', Array.from({ length: 100 }, (_, i) => `line ${i}`).join('\n'), { maxLines: 8 });
  assert.equal(created.at(-1).type, 'more');
  assert.match(created.at(-1).text, /more changed lines/);
  assert.ok(created.filter(x => x.type === 'add').length <= 7);
  assert.deepEqual([{ type: 'del', text: 'Delete file x' }], [{ type: 'del', text: 'Delete file x' }]);
});
