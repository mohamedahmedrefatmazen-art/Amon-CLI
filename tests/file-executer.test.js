import assert from 'node:assert/strict';
import path from 'node:path';
import { existsSync, mkdirSync } from 'node:fs';
import { readFile as readFromDisk, symlink, writeFile } from 'node:fs/promises';
import { after, before, mock, test } from 'node:test';
import { makeTempDir, removeTempDir } from './helpers/tmp.js';

const originalCwd = process.cwd();
const tempDir = makeTempDir();
const project = path.join(tempDir, 'project');
let readFile, writeFileContentToDisk, readFolder, listFiles, listProjectStructure, modifyProjectStructure;

before(async () => {
  mkdirSync(project);
  process.chdir(project);
  mock.module('../services/approvalGate.js', {
    exports: { requestApproval: () => assert.fail('Unexpected approval request') },
  });
  ({ readFile, writeFileContentToDisk, readFolder, listFiles, listProjectStructure, modifyProjectStructure }
    = await import('../services/file-executer.js'));
});

after(() => {
  process.chdir(originalCwd);
  removeTempDir(tempDir);
  mock.restoreAll();
});

test('writeFileContentToDisk creates missing parents and writes the exact content', async () => {
  const filePath = 'nested/folder/message.txt';
  const code = 'Hello, world!\nSecond line\n';
  const result = await writeFileContentToDisk({ filePath, code });
  assert.equal(result, `Successfully wrote ${filePath}.`);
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
test.todo('returns an error when filePath or code is missing');
