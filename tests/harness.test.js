import assert from 'node:assert/strict';
import { existsSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { test } from 'node:test';
import { makeTempDir, removeTempDir } from './helpers/tmp.js';

test('the test runner executes assertions', () => {
  assert.equal(1 + 1, 2);
});

test('temporary directories and their contents are removed', () => {
  const dir = makeTempDir();
  try {
    assert.ok(isAbsolute(dir));
    assert.ok(statSync(dir).isDirectory());
    writeFileSync(join(dir, 'example.txt'), 'example');
  } finally {
    removeTempDir(dir);
  }
  assert.equal(existsSync(dir), false);
});
