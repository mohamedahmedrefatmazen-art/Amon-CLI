import assert from 'node:assert/strict';
import { readFile as readFromDisk, writeFile } from 'node:fs/promises';
import { after, before, mock, test } from 'node:test';
import { makeTempDir, removeTempDir } from './helpers/tmp.js';

const originalCwd = process.cwd();
const tempDir = makeTempDir();
let readFile, writeFileContentToDisk;

before(async () => {
  process.chdir(tempDir);
  mock.module('../services/approvalGate.js', {
    exports: { requestApproval: () => assert.fail('Unexpected approval request') },
  });
  ({ readFile, writeFileContentToDisk } = await import('../services/file-executer.js'));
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

test.todo('rejects a filePath that escapes the project folder (../outside.txt)');
test.todo('returns an error when filePath or code is missing');
