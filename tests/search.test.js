import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { after, before, mock, test } from 'node:test';
import { makeTempDir, removeTempDir } from './helpers/tmp.js';

const cwd = process.cwd();
const temp = makeTempDir();
let searchFiles;
before(async () => {
  process.chdir(temp);
  mock.module('../services/approvalGate.js', { exports: { requestApproval: () => assert.fail('Search must not request approval') } });
  ({ searchFiles } = await import('../services/file-executer.js'));
});
after(() => { process.chdir(cwd); removeTempDir(temp); mock.restoreAll(); });

test('search returns matching file lines with optional case, path, and glob filters', async () => {
  await fs.mkdir(path.join(temp, 'src'), { recursive: true });
  await fs.mkdir(path.join(temp, 'node_modules', 'pkg'), { recursive: true });
  await fs.mkdir(path.join(temp, '.git', 'objects'), { recursive: true });
  await fs.writeFile(path.join(temp, 'src', 'a.js'), 'Alpha here\nother\nALPHA there');
  await fs.writeFile(path.join(temp, 'src', 'b.txt'), 'alpha text');
  await fs.writeFile(path.join(temp, 'node_modules', 'pkg', 'ignored.js'), 'alpha ignored');
  await fs.writeFile(path.join(temp, '.git', 'objects', 'ignored.js'), 'alpha ignored');
  await fs.writeFile(path.join(temp, 'binary.dat'), Buffer.from([0, 97, 108, 112, 104, 97]));
  assert.equal(await searchFiles({ pattern: 'alpha', ignore_case: true, path: 'src', glob: '**/*.js' }),
    'src/a.js:1: Alpha here\nsrc/a.js:3: ALPHA there');
  assert.equal(await searchFiles({ pattern: '^other$', path: 'src' }), 'src/a.js:2: other');
  const allMatches = await searchFiles({ pattern: 'alpha', ignore_case: true });
  assert.match(allMatches, /src\/a\.js:1: Alpha here/);
  assert.match(allMatches, /src\/b\.txt:1: alpha text/);
  assert.doesNotMatch(allMatches, /node_modules|\.git|binary\.dat/);
  assert.equal(await searchFiles({ pattern: 'nope' }), 'No matches found.');
  assert.match(await searchFiles({ pattern: '[' }), /invalid search pattern/);
  assert.match(await searchFiles({ pattern: 'alpha', path: '../outside' }), /outside the project/);
});

test('search caps results at 200 and reports the cap', async () => {
  await fs.writeFile(path.join(temp, 'many.txt'), Array.from({ length: 205 }, (_, i) => `hit ${i}`).join('\n'));
  const output = await searchFiles({ pattern: 'hit', path: 'many.txt' });
  assert.equal(output.split('\n').length, 201);
  assert.match(output, /Results capped at 200 matches/);
  assert.match(output, /^many\.txt:1:/);
  assert.match(output, /many\.txt:200:/);
});
