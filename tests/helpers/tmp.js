import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

export function makeTempDir() {
  return mkdtempSync(resolve(tmpdir(), 'amon-test-'));
}

export function removeTempDir(dir) {
  rmSync(dir, { recursive: true, force: true });
}
