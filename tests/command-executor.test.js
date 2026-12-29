import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { join } from 'node:path';
import { after, mock, test } from 'node:test';
import { makeTempDir, removeTempDir } from './helpers/tmp.js';

const requestApproval = mock.fn(async () => false);
mock.module('../services/approvalGate.js', { exports: { requestApproval } });

const originalDir = process.cwd();
const root = makeTempDir();
after(async () => {
  process.chdir(originalDir);
  for (let attempt = 0; ; attempt++) {
    try {
      removeTempDir(root);
      break;
    } catch (error) {
      if (attempt >= 50 || !['EPERM', 'EBUSY'].includes(error.code)) throw error;
      await delay(100);
    }
  }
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

test('command approval receives the cancellation signal', async () => {
  const { signal } = new AbortController();
  await executeCommand({ command: 'echo example' }, { signal });
  assert.equal(requestApproval.mock.calls.at(-1).arguments[1].signal, signal);
});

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

test('abort kills the child process promptly', { timeout: 12000 }, async () => {
  const controller = new AbortController();
  requestApproval.mock.mockImplementationOnce(async () => true);
  const command = `node -e "const fs=require('fs'); fs.writeFileSync('pid', String(process.pid)); const timer=setInterval(()=>{if(fs.existsSync('stop-child')) clearInterval(timer)}, 50)"`;
  const pending = executeCommand({ command }, { signal: controller.signal });
  let pid;
  try {
    for (let i = 0; i < 250 && !existsSync('pid'); i++) await delay(20);
    pid = Number(readFileSync('pid', 'utf8'));
    assert.ok(pid > 0);
    const abortedAt = performance.now();
    controller.abort();
    assert.equal(await pending, 'Command cancelled by user.');
    assert.ok(performance.now() - abortedAt < 5000);
    const childExitedBy = performance.now() + 5000;
    let childExited = false;
    while (performance.now() < childExitedBy) {
      try {
        process.kill(pid, 0);
        await delay(50);
      } catch (error) {
        if (error.code !== 'ESRCH') throw error;
        childExited = true;
        break;
      }
    }
    assert.equal(childExited, true, `child process ${pid} remained alive after abort`);
  } finally {
    controller.abort();
    if (pid > 0) {
      writeFileSync(join(root, 'stop-child'), 'stop');
      const cleanupBy = performance.now() + 5000;
      while (performance.now() < cleanupBy) {
        try {
          process.kill(pid, 0);
          await delay(50);
        } catch (error) {
          if (error.code !== 'ESRCH') throw error;
          break;
        }
      }
    }
  }
});
