import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { after, mock, test } from 'node:test';
import { makeTempDir, removeTempDir } from './helpers/tmp.js';

const requestApproval = mock.fn(async () => false);
mock.module('../services/approvalGate.js', { exports: { requestApproval } });

const originalDir = process.cwd();
const root = makeTempDir();
after(() => {
  process.chdir(originalDir);
  removeTempDir(root);
});
process.chdir(root);
const { executeCommand } = await import('../services/commandExecutor.js');

async function runCommand(command, approved) {
  requestApproval.mock.resetCalls();
  requestApproval.mock.mockImplementationOnce(async () => approved);
  const result = await executeCommand({ command, cwd: '.' });
  assert.equal(requestApproval.mock.callCount(), 1);
  assert.ok(requestApproval.mock.calls[0].arguments[0].includes(command));
  return result;
}

test('refusing approval prevents the command from creating a file', async () => {
  const command = `node -e "require('node:fs').writeFileSync('marker', 'ran')"`;
  const result = await runCommand(command, false);
  assert.equal(result, 'Action refused by user.');
  assert.equal(existsSync(join(root, 'marker')), false);
});

test('an approved command returns the Node version', async () => {
  const result = await runCommand('node -v', true);
  assert.match(result, /^Command executed successfully/);
  assert.ok(result.includes(process.version));
});

test('an approved command with a nonzero exit reports failure', async () => {
  const result = await runCommand('node -e "process.exit(3)"', true);
  assert.match(result, /^Command failed with error/);
});
