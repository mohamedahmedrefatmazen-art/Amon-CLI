import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { after, before, mock, test } from 'node:test';
import { makeTempDir, removeTempDir } from './helpers/tmp.js';

const cwd = process.cwd();
const temp = makeTempDir();
let readFile;
before(async () => {
  process.chdir(temp);
  mock.module('../services/approvalGate.js', { exports: { requestApproval: () => assert.fail('Read must not request approval') } });
  ({ readFile } = await import('../services/file-executer.js'));
});
after(() => { process.chdir(cwd); removeTempDir(temp); mock.restoreAll(); });

test('read_file returns numbered ranges and preserves unrestricted behavior', async () => {
  await fs.writeFile(path.join(temp, 'lines.txt'), 'one\r\ntwo\nthree\r\nfour');
  assert.equal(await readFile('lines.txt'), 'one\r\ntwo\nthree\r\nfour');
  assert.equal(await readFile({ filePath: 'lines.txt', offset: 2, limit: 2 }), '2: two\n3: three\n[lines 2-3 of 4]');
  assert.equal(await readFile({ filePath: 'lines.txt', offset: 4 }), '4: four\n[lines 4-4 of 4]');
  assert.match(await readFile({ filePath: 'lines.txt', offset: 8, limit: 2 }), /lines 4-4 of 4/);
  assert.match(await readFile({ filePath: 'lines.txt', offset: 0 }), /positive 1-based/);
  assert.match(await readFile({ filePath: 'lines.txt', limit: 0 }), /positive number/);
});
