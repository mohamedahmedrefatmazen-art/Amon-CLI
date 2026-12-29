import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { after, before, mock, test } from 'node:test';
import { makeTempDir, removeTempDir } from './helpers/tmp.js';

const cwd = process.cwd();
const temp = makeTempDir();
let globFiles;
before(async () => {
  process.chdir(temp);
  mock.module('../services/approvalGate.js', { exports: { requestApproval: () => assert.fail('Glob must not request approval') } });
  ({ globFiles } = await import('../services/file-executer.js'));
});
after(() => { process.chdir(cwd); removeTempDir(temp); mock.restoreAll(); });

test('glob returns sorted relative paths, supports scoped ** patterns, and skips dependency folders', async () => {
  await fs.mkdir(path.join(temp, 'src', 'nested'), { recursive: true });
  await fs.mkdir(path.join(temp, 'node_modules', 'pkg'), { recursive: true });
  await fs.mkdir(path.join(temp, '.git', 'objects'), { recursive: true });
  await fs.writeFile(path.join(temp, 'src', 'z.component.ts'), '');
  await fs.writeFile(path.join(temp, 'src', 'nested', 'a.component.ts'), '');
  await fs.writeFile(path.join(temp, 'src', 'plain.ts'), '');
  await fs.writeFile(path.join(temp, 'node_modules', 'pkg', 'ignored.component.ts'), '');
  await fs.writeFile(path.join(temp, '.git', 'objects', 'ignored.component.ts'), '');
  assert.equal(await globFiles({ pattern: '**/*.component.ts' }), 'src/nested/a.component.ts\nsrc/z.component.ts');
  assert.equal(await globFiles({ pattern: '*.ts', path: 'src' }), 'src/plain.ts\nsrc/z.component.ts');
  assert.equal(await globFiles({ pattern: '*.none' }), 'No files matched.');
  assert.match(await globFiles({ pattern: '**/*', path: '../outside' }), /outside the project/);
});

test('glob caps results at 200 and reports the cap', async () => {
  await fs.mkdir(path.join(temp, 'many'), { recursive: true });
  await Promise.all(Array.from({ length: 205 }, (_, i) => fs.writeFile(path.join(temp, 'many', `file-${String(i).padStart(3, '0')}.ts`), '')));
  const output = await globFiles({ pattern: '*.ts', path: 'many' });
  const lines = output.split('\n');
  assert.equal(lines.length, 201);
  assert.equal(lines[0], 'many/file-000.ts');
  assert.equal(lines[199], 'many/file-199.ts');
  assert.match(lines[200], /Results capped at 200 files/);
});
