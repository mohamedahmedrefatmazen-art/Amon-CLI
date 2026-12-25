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

function exchange(...ids) {
  return [
    { role: 'assistant', tool_calls: ids.map(id => ({ id })) },
    ...ids.map(tool_call_id => ({ role: 'tool', tool_call_id, content: 'ok' })),
  ];
}

test('pruneContext never separates an assistant tool_call from its tool result', () => {
  const group = exchange('a');
  assert.deepEqual(pruneContext([...messages, ...group, messages[2]], 3),
    [messages[0], ...group, messages[2]]);
});

test('pruneContext keeps all three results when the cut falls between them', () => {
  const group = exchange('a', 'b', 'c');
  assert.deepEqual(pruneContext([...messages, ...group, messages[3]], 4),
    [messages[0], ...group, messages[3]]);
});

test('pruneContext preserves matching calls and results across randomized histories', () => {
  let seed = 42;
  function randomInt(n) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed / 2 ** 32 * n);
  }

  for (let sample = 0; sample < 100; sample++) {
    const history = [messages[0]];
    for (let turn = 0; turn < 6; turn++) {
      history.push(messages[1]);
      const groups = randomInt(4);
      for (let g = 0; g < groups; g++) {
        const ids = Array.from({ length: 1 + randomInt(5) }, (_, i) => `${turn}-${g}-${i}`);
        history.push(...exchange(...ids));
      }
      history.push(messages[2]);
    }
    for (let limit = 1; limit <= history.length; limit++) {
      const kept = pruneContext(history, limit);
      assert.equal(kept[0], history[0]);
      const pending = new Set();
      for (const message of kept) {
        for (const call of message.tool_calls ?? []) pending.add(call.id);
        if (message.role === 'tool') assert.ok(pending.delete(message.tool_call_id));
      }
      assert.equal(pending.size, 0);
    }
  }
});
