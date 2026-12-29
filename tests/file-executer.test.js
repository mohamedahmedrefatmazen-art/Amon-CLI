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
let createProjectSkeleton, createDirectory, buildProjectFromBlueprint;
let readFile, writeFileContentToDisk, readFolder, listFiles, listProjectStructure, modifyProjectStructure;

before(async () => {
  mkdirSync(project);
  process.chdir(project);
  mock.module('../services/approvalGate.js', {
    exports: { requestApproval: (...args) => approval.requestApproval(...args) },
  });
  ({ readFile, writeFileContentToDisk, readFolder, listFiles, listProjectStructure, modifyProjectStructure, createProjectSkeleton, createDirectory, buildProjectFromBlueprint }
    = await import('../services/file-executer.js'));
});

after(() => {
  process.chdir(originalCwd);
  removeTempDir(tempDir);
  mock.restoreAll();
});

test('writeFileContentToDisk refuses without creating parents or overwriting files', async t => {
  t.mock.method(approval, 'requestApproval', async () => false);
  await writeFile('existing.txt', 'original');
  for (const filePath of ['refused/new.txt', 'existing.txt']) {
    assert.equal(await writeFileContentToDisk({ filePath, code: 'new' }), 'Action refused by user.');
  }
  assert.equal(existsSync('refused'), false);
  assert.equal(await readFromDisk('existing.txt', 'utf8'), 'original');
});

test('writeFileContentToDisk creates missing parents and writes the exact content', async t => {
  const prompt = t.mock.method(approval, 'requestApproval', async () => true);
  const filePath = 'nested/folder/message.txt';
  const code = 'Hello, 🌍!\nSecond line\n';
  const result = await writeFileContentToDisk({ filePath, code });
  assert.equal(prompt.mock.calls[0].arguments[0], `Write ${filePath} (${Buffer.byteLength(code)} bytes)`);
  assert.ok(prompt.mock.calls[0].arguments[1].diff.some(line => line.type === 'add' && line.text === 'Hello, 🌍!'));
  assert.equal(result, `Successfully wrote ${filePath} (${Buffer.byteLength(code)} bytes).`);
  assert.equal(await readFromDisk(filePath, 'utf8'), code);
});

test('writeFileContentToDisk overwrites an existing file', async t => {
  t.mock.method(approval, 'requestApproval', () => true);
  const filePath = 'overwrite.txt';
  await writeFileContentToDisk({ filePath, code: 'original content' });
  await writeFileContentToDisk({ filePath, code: 'new' });
  assert.equal(await readFromDisk(filePath, 'utf8'), 'new');
});

for (const [name, original, code, expected] of [
  ['CRLF', 'a\r\nb\r\n', 'a\nc\n', 'a\r\nc\r\n'],
  ['LF', 'a\nb\n', 'a\r\nc\r\n', 'a\nc\n'],
  ['BOM', '\uFEFFa\r\n', 'é\n', '\uFEFFé\r\n'],
  ['existing BOM in code', '\uFEFFa\n', '\uFEFFb\n', '\uFEFFb\n'],
  ['new file', undefined, 'a\r\nb\n', 'a\r\nb\n'],
  ['mixed endings', 'a\r\nb\n', 'c\nd\r\n', 'c\nd\r\n'],
]) {
  test('writeFileContentToDisk preserves ' + name, async t => {
    t.mock.method(approval, 'requestApproval', () => true);
    const filePath = name + '.txt';
    if (original !== undefined) await writeFile(filePath, original);
    const result = await writeFileContentToDisk({ filePath, code });
    assert.equal(await readFromDisk(filePath, 'utf8'), expected);
    const { size } = await fs.stat(filePath);
    assert.equal(result, `Successfully wrote ${filePath} (${size} bytes).`);
  });
}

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

test('reads a normal nested path after writing it', async t => {
  t.mock.method(approval, 'requestApproval', () => true);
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
  t.mock.method(approval, 'requestApproval', () => true);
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

test('a refusal leads the batch result and stops further prompts and writes', async t => {
  const prompt = t.mock.method(approval, 'requestApproval', () => true);
  prompt.mock.mockImplementationOnce(() => false, 1);
  const result = await modifyProjectStructure({ actions: [
    { type: 'create_file', path: 'done.txt', content: 'ok' },
    { type: 'rename', path: 'done.txt', newPath: 'declined.txt' },
    { type: 'create_file', path: 'later.txt' },
  ] });
  assert.equal(result, 'Action refused by user: rename done.txt\nCreated file: done.txt');
  assert.equal(prompt.mock.callCount(), 2);
  assert.equal(prompt.mock.calls[1].arguments[0], 'Rename done.txt -> declined.txt');
  assert.equal(await readFromDisk('done.txt', 'utf8'), 'ok');
  assert.equal(existsSync('declined.txt'), false);
  assert.equal(existsSync('later.txt'), false);
});

test('a renamed junction cannot redirect a later batch write', async t => {
  mkdirSync('source');
  try {
    await symlink(tempDir, 'source/link', process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) {
    if (['EPERM', 'EACCES'].includes(error.code)) return t.skip(`Cannot create junction: ${error.message}`);
    throw error;
  }
  t.mock.method(approval, 'requestApproval', () => true);
  const result = await modifyProjectStructure({ actions: [
    { type: 'rename', path: 'source', newPath: 'moved' },
    { type: 'create_file', path: 'moved/link/leak.txt' },
    { type: 'create_file', path: 'after-error.txt' },
  ] });
  assert.equal(result, 'Error: path "moved/link/leak.txt" is outside the project folder.');
  assert.ok(existsSync('moved/link'));
  assert.equal(existsSync(path.join(tempDir, 'leak.txt')), false);
  assert.equal(existsSync('after-error.txt'), false);
});

test('blueprints report truncated and missing writes', async t => {
  t.mock.method(approval, 'requestApproval', () => true);
  const write = t.mock.method(fs, 'writeFile', target => writeFile(target, 'x'));
  const files = [{ path: 'message', content: 'é' }];
  assert.match(await buildBlueprint({ projectName: 'short', files }), /^Error: expected 2 bytes .*found 1/);
  write.mock.mockImplementation(async () => {});
  assert.match(await buildBlueprint({ projectName: 'missing', files }), /^Error: could not verify .*message/);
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

test('createDirectory creates exactly the approved empty folder', async t => {
  const prompt = t.mock.method(approval, 'requestApproval', () => true);
  const before = await fs.readdir(project);
  assert.equal(await createDirectory({ dirPath: 'photos' }), 'Created folder photos.');
  assert.equal(prompt.mock.calls[0].arguments[0], 'Create folder photos');
  assert.deepEqual(await fs.readdir('photos'), []);
  assert.deepEqual((await fs.readdir(project)).sort(), [...before, 'photos'].sort());
});

test('createDirectory respects refusal without creating parents', async t => {
  t.mock.method(approval, 'requestApproval', () => false);
  assert.equal(await createDirectory({ dirPath: 'declined/photos' }), 'Action refused by user.');
  assert.equal(existsSync('declined'), false);
});

test('createDirectory rejects traversal before approval', async () => {
  assert.match(await createDirectory({ dirPath: '../outside' }), /outside the project folder/);
  assert.equal(existsSync(path.join(tempDir, 'outside')), false);
});

test('createDirectory verifies the folder after mkdir', async t => {
  t.mock.method(approval, 'requestApproval', () => true);
  t.mock.method(fs, 'mkdir', async () => {});
  assert.match(await createDirectory({ dirPath: 'missing-folder' }), /^Error:/);
});

for (const build of [createSkeleton, buildBlueprint]) {
  test(build.name + ' rejects escaping roots and entries before approval or writes', async () => {
    for (const args of [
      { projectName: '../outside' },
      { projectName: 'unsafe', directories: ['valid', '../../x'] },
      { projectName: 'unsafe', files: ['../sibling'] },
    ]) {
      assert.match(await build(args), /outside the project folder/);
    }
    for (const target of ['../outside', '../x', 'unsafe', 'sibling']) assert.equal(existsSync(target), false);
  });
}

function createSkeleton(args) { return createProjectSkeleton(args); }
function buildBlueprint(args) { return buildProjectFromBlueprint(args); }

test('blueprints guard nested paths and flat file objects', async () => {
  const directories = [{ type: 'directory', name: 'src', contents: [{ type: 'file', name: '../../escape' }] }];
  assert.match(await buildProjectFromBlueprint({ projectName: 'unsafe', directories }), /outside the project folder/);
  assert.match(await buildProjectFromBlueprint({ projectName: 'unsafe', files: [{ path: '../escape' }] }),
    /outside the project folder/);
  assert.equal(existsSync('unsafe'), false);
  assert.equal(existsSync('escape'), false);
});

test('blueprint placeholders preserve nested file contents', async t => {
  t.mock.method(approval, 'requestApproval', () => true);
  await buildProjectFromBlueprint({
    projectName: 'tree',
    directories: [{ type: 'directory', name: 'src', contents: [{ type: 'file', name: 'index.js', code: 'abc' }] }],
    files: ['src/index.js', { path: 'README', content: 'hello' }],
  });
  assert.equal(await readFromDisk('tree/src/index.js', 'utf8'), 'abc');
  assert.equal(await readFromDisk('tree/README', 'utf8'), 'hello');
});

test('file approval receives the cancellation signal', async t => {
  const { signal } = new AbortController();
  const prompt = t.mock.method(approval, 'requestApproval', () => false);
  await modifyProjectStructure({ actions: [{ type: 'create_file', path: 'signal.txt' }] }, { signal });
  assert.equal(prompt.mock.calls[0].arguments[1].signal, signal);
});

test('pre-aborted writes skip approval and parent creation', async t => {
  const prompt = t.mock.method(approval, 'requestApproval', () => true);
  const result = await writeFileContentToDisk({ filePath: 'cancelled/x', code: 'x' }, { signal: AbortSignal.abort() });
  assert.equal(result, 'Cancelled by user.');
  assert.equal(prompt.mock.callCount(), 0);
  assert.equal(existsSync('cancelled'), false);
});

test('abort during the second approval stops a batch even if approval arrives late', async t => {
  const controller = new AbortController();
  const pending = Promise.withResolvers();
  const started = Promise.withResolvers();
  const prompt = t.mock.method(approval, 'requestApproval', () => true);
  prompt.mock.mockImplementationOnce(() => {
    started.resolve();
    return pending.promise;
  }, 1);
  const batch = modifyProjectStructure({ actions: [
    { type: 'create_file', path: 'before.txt', content: 'ok' },
    { type: 'rename', path: 'before.txt', newPath: 'after.txt' },
    { type: 'create_file', path: 'third.txt' },
  ] }, { signal: controller.signal });
  await started.promise;
  controller.abort();
  assert.equal(await batch, 'Cancelled by user.\nCreated file: before.txt');
  pending.resolve(true);
  assert.equal(await readFromDisk('before.txt', 'utf8'), 'ok');
  assert.equal(prompt.mock.callCount(), 2);
  assert.equal(existsSync('after.txt'), false);
  assert.equal(existsSync('third.txt'), false);
});

test('blueprints report a missing folder after mkdir', async t => {
  t.mock.method(approval, 'requestApproval', () => true);
  mkdirSync('lost-folder');
  t.mock.method(fs, 'mkdir', async () => {});
  const result = await buildProjectFromBlueprint({ projectName: 'lost-folder', directories: ['missing'] });
  assert.match(result, /^Error:.*missing/);
});

test('blueprints verify EEXIST placeholders and reject files at directory paths', async t => {
  t.mock.method(approval, 'requestApproval', () => true);
  mkdirSync('collision/folder', { recursive: true });
  await writeFile('collision/file', 'keep');
  assert.match(await buildProjectFromBlueprint({ projectName: 'collision', directories: ['file'] }), /^Error:.*file/);
  t.mock.method(fs, 'writeFile', async () => { throw Object.assign(new Error('exists'), { code: 'EEXIST' }); });
  assert.match(await buildProjectFromBlueprint({ projectName: 'collision', files: ['folder'] }), /^Error:.*Expected a file/);
});

test('project builders stop between parent mkdir and file write', async t => {
  t.mock.method(approval, 'requestApproval', () => true);
  const mkdir = fs.mkdir;
  let controller;
  t.mock.method(fs, 'mkdir', async (target, options) => {
    const created = await mkdir(target, options);
    if (path.basename(target) === 'parent') controller.abort();
    return created;
  });
  for (const build of [createProjectSkeleton, buildProjectFromBlueprint]) {
    controller = new AbortController();
    const result = await build({ projectName: build.name, files: ['parent/x', 'y'] }, project, { signal: controller.signal });
    assert.match(result, /^Cancelled by user\.[\s\S]*parent/);
    assert.equal(existsSync(path.join(build.name, 'parent/x')), false);
    assert.equal(existsSync(path.join(build.name, 'y')), false);
  }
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
