import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { after, before, beforeEach, afterEach, mock, test } from 'node:test';
import { makeTempDir, removeTempDir } from './helpers/tmp.js';

const cwd = process.cwd();
const project = makeTempDir();
const dir = path.join(project, '.amon-memory');
const requestApproval = mock.fn(() => assert.fail('Unexpected approval request'));
let memory, log, error;

before(async () => {
  process.chdir(project);
  mock.module('../services/approvalGate.js', { exports: { requestApproval } });
  const { MemoryManager } = await import('../kernel/memory.js');
  memory = new MemoryManager();
});

beforeEach(t => {
  log = t.mock.method(console, 'log', () => {});
  error = t.mock.method(console, 'error', () => {});
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
  assert.equal(requestApproval.mock.callCount(), 0);
});

after(() => {
  process.chdir(cwd);
  removeTempDir(project);
});

const output = fn => fn.mock.calls.map(call => call.arguments.join(' ')).join('\n');

test('project memory writes and merges UTF-8 JSON without approval', async () => {
  await memory.updateProjectSummary({ currentFocus: 'old', keyDecisions: ['keep'] });
  await memory.updateProjectSummary({ currentFocus: 'ملخص' });
  const data = JSON.parse(await fs.readFile(path.join(dir, 'project-summary.json'), 'utf8'));
  assert.equal(data.currentFocus, 'ملخص');
  assert.deepEqual(data.keyDecisions, ['keep']);
  assert.ok(Number.isInteger(data.lastUpdated));
  assert.equal(await fs.stat(path.join(dir, 'project-summary.json')).then(() => true), true);
  assert.doesNotMatch(output(error), /Error writing summary/);
  assert.doesNotMatch(output(log), /Successfully wrote summary/);
});

test('blocked memory directory returns an error without success output', async () => {
  await fs.writeFile(dir, 'blocked');
  const result = await memory.updateProjectSummary({});
  assert.match(result, /^Error writing summary:.*(EEXIST|ENOTDIR|EPERM)/);
  assert.doesNotMatch(output(error), /Error writing summary/);
  assert.doesNotMatch(output(log), /Successfully wrote summary/);
});

test('a size mismatch is returned as an error', async t => {
  t.mock.method(fs, 'stat', async () => ({ size: 0 }));
  const result = await memory.updateProjectSummary({});
  assert.match(result, /^Error writing summary:.*expected \d+ bytes, found 0/);
  assert.doesNotMatch(output(error), /expected \d+ bytes, found 0/);
  assert.doesNotMatch(output(log), /Successfully wrote summary/);
});
