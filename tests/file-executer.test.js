import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import { existsSync, mkdirSync } from 'node:fs';
import { readFile as readFromDisk, symlink, writeFile } from 'node:fs/promises';
import { after, before, mock, test } from 'node:test';
import { makeTempDir, removeTempDir } from './helpers/tmp.js';

const originalCwd = process.cwd();
const tempDir = makeTempDir();
const project = path.join(tempDir, 'project');
const approval = { requestApproval: () => assert.fail('Unexpected approval request') };
let createProjectSkeleton;
let readFile, writeFileContentToDisk, readFolder, listFiles, listProjectStructure, modifyProjectStructure;

before(async () => {
  mkdirSync(project);
  process.chdir(project);
  mock.module('../services/approvalGate.js', {
    exports: { requestApproval: (...args) => approval.requestApproval(...args) },
  });
  ({ readFile, writeFileContentToDisk, readFolder, listFiles, listProjectStructure, modifyProjectStructure, createProjectSkeleton }
    = await import('../services/file-executer.js'));
});

after(() => {
  process.chdir(originalCwd);
  removeTempDir(tempDir);
  mock.restoreAll();
});

test('writeFileContentToDisk creates missing parents and writes the exact content', async () => {
  const filePath = 'nested/folder/message.txt';
  const code = 'Hello, 🌍!\nSecond line\n';
  const result = await writeFileContentToDisk({ filePath, code });
  assert.equal(result, `Successfully wrote ${filePath} (${Buffer.byteLength(code)} bytes).`);
  assert.equal(await readFromDisk(filePath, 'utf8'), code);
});

test('writeFileContentToDisk overwrites an existing file', async () => {
  const filePath = 'overwrite.txt';
  await writeFileContentToDisk({ filePath, code: 'original content' });
  await writeFileContentToDisk({ filePath, code: 'new' });
  assert.equal(await readFromDisk(filePath, 'utf8'), 'new');
});

test('readFile accepts a string or an object with filePath', async () => {
  const filePath = 'read.txt';
  const content = 'First line\nSecond line\n';
  await writeFile(filePath, content);
  assert.equal(await readFile(filePath), content);
  assert.equal(await readFile({ filePath }), content);
});

test('readFile reports a missing filePath', async () => {
  const error = 'Error: filePath argument is missing';
  assert.equal(await readFile(), error);
  assert.equal(await readFile({}), error);
});

test('rejects a filePath that escapes the project folder (../outside.txt)', async () => {
  const result = await writeFileContentToDisk({ filePath: '../outside.txt', code: 'blocked' });
  assert.equal(result, 'Error: path "../outside.txt" is outside the project folder.');
  assert.equal(existsSync(path.join(tempDir, 'outside.txt')), false);
});

test('rejects an absolute path in a sibling with the same prefix', async () => {
  const filePath = path.join(tempDir, 'project-other.txt');
  assert.equal(await writeFileContentToDisk({ filePath, code: 'blocked' }),
    `Error: path "${filePath}" is outside the project folder.`);
  assert.equal(existsSync(filePath), false);
});

test('reads a normal nested path after writing it', async () => {
  const filePath = 'src/lib/example.txt';
  await writeFileContentToDisk({ filePath, code: 'nested' });
  assert.equal(await readFile(filePath), 'nested');
});

test('rejects reads and listings outside the project', async () => {
  await writeFile('../something', 'outside');
  assert.equal(await readFile('../something'), 'Error: path "../something" is outside the project folder.');
  const error = 'Error: path ".." is outside the project folder.';
  assert.equal(await readFolder('..'), error);
  assert.equal(await listFiles({ directory: '..' }), error);
  assert.equal(await listProjectStructure({ directory: '..' }), error);
});

test('rejects writes through a link to the parent directory', async () => {
  await symlink(tempDir, 'linked', process.platform === 'win32' ? 'junction' : 'dir');
  const result = await writeFileContentToDisk({ filePath: 'linked/link.txt', code: 'blocked' });
  assert.equal(result, 'Error: path "linked/link.txt" is outside the project folder.');
  assert.equal(existsSync(path.join(tempDir, 'link.txt')), false);
});

test('rejects a whole batch before approval if a rename escapes', async () => {
  const result = await modifyProjectStructure({ actions: [
    { type: 'create_file', path: 'first.txt' },
    { type: 'rename', path: 'first.txt', newPath: '../escaped.txt' },
  ] });
  assert.equal(result, 'Error: path "../escaped.txt" is outside the project folder.');
  assert.equal(existsSync('first.txt'), false);
});

test('returns an error when filePath or code is missing or invalid without writing', async () => {
  const filePath = 'invalid/new.txt';
  const before = await fs.readdir(project);
  for (const args of [undefined, { code: 'x' }, { filePath: '', code: 'x' },
    { filePath: 42, code: 'x' }, { filePath }, { filePath, code: null }, { filePath, code: 42 }]) {
    assert.match(await writeFileContentToDisk(args), /^Error:/);
  }
  assert.deepEqual(await fs.readdir(project), before);
  assert.equal(existsSync(filePath), false);
});

test('rejects a size mismatch and a failed stat', async t => {
  const args = { filePath: 'verify.txt', code: 'abc' };
  const stat = t.mock.method(fs, 'stat', async () => ({ isFile: () => true, size: 1 }));
  assert.match(await writeFileContentToDisk(args), /^Error: expected 3 bytes .*found 1/);
  stat.mock.mockImplementation(async () => { throw new Error('stat failed'); });
  assert.match(await writeFileContentToDisk(args), /^Error:.*stat failed/);
});

test('modifyProjectStructure creates approved directories and files on disk', async t => {
  t.mock.method(approval, 'requestApproval', () => true);
  const result = await modifyProjectStructure({ actions: [
    { type: 'create_directory', path: 'approved' },
    { type: 'create_file', path: 'approved/test.txt', content: 'hello' },
  ] });
  assert.equal(result, 'Created directory: approved\nCreated file: approved/test.txt');
  assert.ok((await fs.stat('approved')).isDirectory());
  assert.equal(await readFromDisk('approved/test.txt', 'utf8'), 'hello');
});

test('structure tools report missing files after a silent write failure', async t => {
  t.mock.method(approval, 'requestApproval', () => true);
  t.mock.method(fs, 'writeFile', async () => {});
  assert.match(await modifyProjectStructure({ actions: [{ type: 'create_file', path: 'lost.txt' }] }),
    /^Error performing create_file on lost\.txt/);
  const result = await createProjectSkeleton({ projectName: 'partial', files: ['one', 'two'] }, project);
  assert.match(result, /^Error creating file one/);
  assert.match(result, /Error creating file two/);
});

test('createProjectSkeleton creates approved folders and placeholders on disk', async t => {
  t.mock.method(approval, 'requestApproval', () => true);
  const result = await createProjectSkeleton({
    projectName: 'app', directories: ['assets/icons'], files: ['src/main.js'],
  }, project);
  assert.match(result, /^Skeleton created/);
  assert.ok((await fs.stat('app/assets/icons')).isDirectory());
  assert.equal(await readFromDisk('app/src/main.js', 'utf8'), '');
});
