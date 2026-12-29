import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { after, before, mock, test } from 'node:test';
import { makeTempDir, removeTempDir } from './helpers/tmp.js';

const originalCwd = process.cwd();
const tempDir = makeTempDir();
const project = path.join(tempDir, 'project');
const approval = { requestApproval: async () => true };
let editFile, readFile, resetReadPaths;

before(async () => {
  await fs.mkdir(project);
  process.chdir(project);
  mock.module('../services/approvalGate.js', { exports: { requestApproval: (...args) => approval.requestApproval(...args) } });
  ({ editFile, readFile, resetReadPaths } = await import('../services/file-executer.js'));
});

after(() => {
  process.chdir(originalCwd);
  removeTempDir(tempDir);
  mock.restoreAll();
});

test('edit_file changes one line in a 2000-line mixed CRLF file byte for byte', async t => {
  t.mock.method(approval, 'requestApproval', async () => true);
  resetReadPaths();
  const lines = Array.from({ length: 2000 }, (_, i) => `line ${i}: preserve Ω`);
  lines[1000] = 'target line';
  const before = Buffer.from(lines.join('\r\n') + '\nlast LF line\n', 'utf8');
  await fs.writeFile('large.txt', before);
  await readFile('large.txt');
  const result = await editFile({ path: 'large.txt', old_string: 'target line', new_string: 'edited line' });
  assert.match(result, /^Successfully edited/);
  const after = await fs.readFile('large.txt');
  const expected = Buffer.from(lines.map(line => line === 'target line' ? 'edited line' : line).join('\r\n') + '\nlast LF line\n', 'utf8');
  assert.deepEqual(after, expected);
  const changed = [];
  for (let i = 0; i < before.length; i++) if (before[i] !== after[i]) changed.push(i);
  assert.ok(changed.length > 0);
  const start = before.indexOf(Buffer.from('target line'));
  const end = start + Buffer.byteLength('target line');
  assert.ok(changed.every(index => index >= start && index < end));
  const [prompt, options] = approval.requestApproval.mock?.calls?.at(-1)?.arguments ?? [];
  assert.equal(prompt, 'Edit large.txt');
  assert.ok(options.diff.some(line => line.type === 'del' && line.text === 'target line'));
  assert.ok(options.diff.some(line => line.type === 'add' && line.text === 'edited line'));
});

test('edit_file reports validation errors and refusal leaves bytes untouched', async t => {
  resetReadPaths();
  await fs.writeFile('cases.txt', 'repeat repeat');
  assert.match(await editFile({ path: 'cases.txt', old_string: 'repeat', new_string: 'single' }), /must be read/);
  await readFile('cases.txt');
  assert.match(await editFile({ path: 'cases.txt', old_string: 'missing', new_string: 'x' }), /not found/);
  assert.match(await editFile({ path: 'cases.txt', old_string: 'repeat', new_string: 'repeat' }), /must be different/);
  assert.match(await editFile({ path: '../outside.txt', old_string: 'x', new_string: 'y' }), /outside the project/);
  assert.match(await editFile({ path: 'cases.txt', old_string: 'repeat', new_string: 'single' }), /appears more than once/);
  assert.match(await editFile({ path: 'cases.txt', old_string: 'repeat', new_string: 'single', replace_all: true }), /^Successfully edited/);

  await fs.writeFile('refuse.txt', 'keep this');
  resetReadPaths();
  await readFile('refuse.txt');
  const original = await fs.readFile('refuse.txt');
  t.mock.method(approval, 'requestApproval', async () => false);
  assert.equal(await editFile({ path: 'refuse.txt', old_string: 'keep', new_string: 'change' }), 'Action refused by user.');
  assert.deepEqual(await fs.readFile('refuse.txt'), original);
});
