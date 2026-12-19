import assert from 'node:assert/strict';
import { after, mock, test } from 'node:test';
import { makeTempDir, removeTempDir } from './helpers/tmp.js';

const cwd = process.cwd();
const dir = makeTempDir();
process.chdir(dir);
after(() => {
  process.chdir(cwd);
  removeTempDir(dir);
});

mock.module('../services/config-service.js', { exports: { getConfig: () => ({}) } });
const { pruneContext, rl } = await import('../services/aiClient.js');
after(() => rl.close());

const messages = [
  { role: 'system', content: 'Instructions' },
  { role: 'user', content: 'First question' },
  { role: 'assistant', content: 'First answer' },
  { role: 'user', content: 'Next question' },
];

test('pruneContext returns the same array below and at the limit', () => {
  assert.strictEqual(pruneContext(messages), messages);
  assert.strictEqual(pruneContext(messages, 4), messages);
});

test('pruneContext keeps the system message and the most recent messages in order', () => {
  const result = pruneContext(messages, 3);
  assert.equal(result.length, 3);
  assert.deepEqual(result, [messages[0], messages[2], messages[3]]);
});

test.todo('pruneContext never separates an assistant tool_call from its tool result');
