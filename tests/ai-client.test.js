import assert from 'node:assert/strict';
import { after, mock, test } from 'node:test';
import { makeTempDir, removeTempDir } from './helpers/tmp.js';
import { createMockProvider, textReply } from './helpers/mockProvider.js';

const cwd = process.cwd();
const dir = makeTempDir();
process.chdir(dir);
after(() => {
  process.chdir(cwd);
  removeTempDir(dir);
});

for (const name of ['GITHUB_MCP_TOKEN', 'FIGMA_ACCESS_TOKEN', 'OPENROUTER_API_KEY',
  'ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'DEEPSEEK_API_KEY', 'KIMI_API_KEY']) {
  delete process.env[name];
}
mock.module('../services/config-service.js', { exports: { getConfig: () => ({ groqApiKey: 'mock' }) } });
mock.module('../services/usageTracker.js', { exports: { recordUsage() {} } });
const create = mock.fn();
class MockGroq {
  chat = { completions: { create } };
}
mock.module('groq-sdk', { exports: { default: MockGroq } });
const {
  pruneContext, rl, markModelFailed, isCoolingDown, FAILED_MODEL_COOLDOWN_MS,
  AllModelsFailedError, createChatCompletionWithFallback, model_list,
  beginTask, endTask, setModelChangeListener,
} = await import('../services/aiClient.js');
after(() => rl.close());

const messages = [
  { role: 'system', content: 'Instructions' },
  { role: 'user', content: 'First question' },
  { role: 'assistant', content: 'First answer' },
  { role: 'user', content: 'Next question' },
];

test('a failed model cools down for exactly three minutes', () => {
  assert.equal(FAILED_MODEL_COOLDOWN_MS, 180_000);
  markModelFailed('test-model', 0);
  assert.equal(isCoolingDown('test-model', 60_000), true);
  assert.equal(isCoolingDown('test-model', FAILED_MODEL_COOLDOWN_MS - 1), true);
  assert.equal(isCoolingDown('test-model', FAILED_MODEL_COOLDOWN_MS), false);
});

test('aborting a request skips fallback and cooldown', async t => {
  t.after(() => create.mock.resetCalls());
  const controller = new AbortController();
  const pending = Promise.withResolvers();
  const provider = createMockProvider([pending.promise, textReply('unexpected fallback')]);
  create.mock.mockImplementation((request, { signal }) => {
    signal.addEventListener('abort', () => pending.reject(new Error('SDK cancelled')), { once: true });
    return provider({ ...request, signal });
  });
  const result = createChatCompletionWithFallback({ messages, signal: controller.signal });
  controller.abort();
  await assert.rejects(result, /SDK cancelled/);
  assert.equal(create.mock.callCount(), 1);
  assert.equal(isCoolingDown(model_list[0]), false);
});

test('fallback skips a failed Groq model until the cooldown expires', async () => {
  const provider = createMockProvider([textReply('fallback'), textReply('again'), textReply('recovered')]);
  create.mock.mockImplementation(provider);
  create.mock.mockImplementationOnce(async () => { throw new Error('429'); });
  const request = time => createChatCompletionWithFallback({ messages, now: () => time });
  await request(100);
  await request(100 + 60_000);
  const result = await request(100 + FAILED_MODEL_COOLDOWN_MS);
  assert.equal(result.choices[0].message.content, 'recovered');
  const [first, second] = model_list;
  assert.deepEqual(create.mock.calls.map(call => call.arguments[0].model),
    [first, second, second, first]);
});

test('a task keeps its fallback after cooldown and warns only when it fails', async t => {
  t.after(() => {
    endTask();
    setModelChangeListener(null);
  });
  const changes = [];
  setModelChangeListener((...args) => changes.push(args));
  const [a, b] = model_list;
  create.mock.resetCalls();
  create.mock.mockImplementation(createMockProvider([
    { ...textReply('fallback'), model: 'alias-one' },
    { ...textReply('still fallback'), model: 'alias-two' },
    { ...textReply('recovered'), model: 'alias-two' },
    textReply('again'),
  ]));
  let time = 100;
  t.after(() => isCoolingDown(b, time + FAILED_MODEL_COOLDOWN_MS));
  const request = () => createChatCompletionWithFallback({ messages, now: () => time });
  markModelFailed(a, time);
  beginTask();
  const first = await request();
  assert.equal(first._amonModel, `groq:${b}`);
  assert.equal(first._amonModelWarning, undefined);
  time += FAILED_MODEL_COOLDOWN_MS;
  const second = await request();
  assert.equal(second._amonModel, first._amonModel);
  assert.equal(second._amonModelWarning, undefined);
  assert.deepEqual(changes, []);

  create.mock.mockImplementationOnce(async () => { throw new Error('429'); });
  const changed = await request();
  const warning = `Model changed from groq:${b} to groq:${a}`;
  assert.equal(changed._amonModel, `groq:${a}`);
  assert.equal(changed._amonModelWarning, warning);
  assert.equal((await request())._amonModelWarning, undefined);
  assert.deepEqual(changes, [[warning, `groq:${b}`, `groq:${a}`]]);
  assert.deepEqual(create.mock.calls.map(call => call.arguments[0].model), [b, b, b, a, a]);
});

test('starting or ending a task resets model preference and warnings', async t => {
  t.after(endTask);
  const [a, b] = model_list;
  create.mock.mockImplementation(createMockProvider(Array(4).fill(textReply('ok'))));
  let time = 2 * FAILED_MODEL_COOLDOWN_MS;
  const request = () => createChatCompletionWithFallback({ messages, now: () => time });
  for (const reset of [beginTask, endTask]) {
    beginTask();
    markModelFailed(a, time);
    assert.equal((await request())._amonModel, `groq:${b}`);
    time += FAILED_MODEL_COOLDOWN_MS;
    reset();
    const result = await request();
    assert.equal(result._amonModel, `groq:${a}`);
    assert.equal(result._amonModelWarning, undefined);
  }
});

test('exhaustion reports the last model and status without the configured key', async () => {
  create.mock.mockImplementation(async () => {
    throw Object.assign(new Error('quota exceeded for mock'), { status: 429 });
  });
  await assert.rejects(createChatCompletionWithFallback({ messages }), error => {
    assert.ok(error instanceof AllModelsFailedError);
    assert.equal(error.message,
      `All models failed. Last error: 429 quota exceeded for [redacted] (groq:${model_list.at(-1)})`);
    return true;
  });
});

test('provider failure warnings use onWarning when supplied', async () => {
  create.mock.mockImplementation(async () => {
    throw Object.assign(new Error('quota exceeded'), { status: 429 });
  });
  const warnings = [];
  await assert.rejects(createChatCompletionWithFallback({
    messages, onWarning: warning => warnings.push(warning), now: () => Date.now() + FAILED_MODEL_COOLDOWN_MS,
  }), AllModelsFailedError);
  assert.equal(warnings.length, model_list.length);
  assert.ok(warnings.every(warning => warning.includes('trying next model')));
  assert.ok(warnings.every(warning => !warning.includes('mock')));
});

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
