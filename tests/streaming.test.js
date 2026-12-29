import assert from 'node:assert/strict';
import { mock, test, after } from 'node:test';
const create = mock.fn();
mock.module('../services/config-service.js', { exports: { getConfig: () => ({ groqApiKey: 'mock' }) } });
mock.module('../services/usageTracker.js', { exports: { recordUsage() {} } });
mock.module('groq-sdk', { exports: { default: class { chat = { completions: { create } }; } } });
mock.module('openai', { exports: { default: class {} } });
mock.module('ollama', { exports: { default: {} } });
mock.module('dotenv', { exports: { default: { config() {} } } });
const ai = await import('../services/aiClient.js');
const { createChatCompletionWithFallback: call, model_list, resetModelHealth } = ai;
after(() => { resetModelHealth(); ai.rl.close(); });
const messages = [{ role: 'user', content: 'hello' }];
const streamOf = chunks => ({ async *[Symbol.asyncIterator]() { for (const chunk of chunks) yield chunk; } });
const delta = (content, extra = {}) => ({ choices: [{ delta: { ...(content ? { content } : {}), ...extra } }] });

test('text deltas arrive in order and returned message equals their join', async () => {
  create.mock.resetCalls(); create.mock.mockImplementation(() => streamOf([
    delta('one '), delta('two'), { choices: [], usage: { prompt_tokens: 7, completion_tokens: 3 } },
  ]));
  const seen = []; const result = await call({ messages, onText: text => seen.push(text) });
  assert.deepEqual(seen, ['one ', 'two']); assert.equal(result.choices[0].message.content, 'one two');
  assert.equal(create.mock.calls[0].arguments[0].stream, true);
  assert.deepEqual(create.mock.calls[0].arguments[0].stream_options, { include_usage: true });
  assert.deepEqual(result.usage, { prompt_tokens: 7, completion_tokens: 3 });
});
test('tool-call fragments are assembled by index', async () => {
  create.mock.resetCalls(); create.mock.mockImplementation(() => streamOf([
    delta(null, { tool_calls: [{ index: 0, id: 'call-x', function: { name: 'read_', arguments: '{"path":' } }] }),
    delta(null, { tool_calls: [{ index: 0, function: { name: 'file', arguments: '"a"}' } }] }),
  ]));
  const result = await call({ messages, onText() {} });
  assert.deepEqual(result.choices[0].message.tool_calls, [{ id: 'call-x', type: 'function', function: { name: 'read_file', arguments: '{"path":"a"}' } }]);
});
test('failure before text falls back; failure after text resets partial output', async () => {
  resetModelHealth(); create.mock.resetCalls(); let n = 0;
  create.mock.mockImplementation(() => { if (++n === 1) throw Error('temporary'); return streamOf([delta('fallback')]); });
  const before = []; assert.equal((await call({ messages, onText: v => before.push(v) })).choices[0].message.content, 'fallback');
  assert.deepEqual(before, ['fallback']);
  resetModelHealth(); create.mock.resetCalls(); n = 0;
  create.mock.mockImplementation(() => ++n === 1
    ? ({ async *[Symbol.asyncIterator]() { yield delta('partial'); throw Error('temporary'); } })
    : streamOf([delta('complete')]));
  const seen = []; const result = await call({ messages, onText: v => seen.push(v) });
  assert.deepEqual(seen, ['partial', null, 'complete']); assert.equal(result.choices[0].message.content, 'complete');
});
test('abort during stream stops promptly without cooling down the model', async () => {
  resetModelHealth(); create.mock.resetCalls(); const controller = new AbortController(); const started = Promise.withResolvers();
  create.mock.mockImplementation((request, { signal }) => ({ async *[Symbol.asyncIterator]() {
    yield delta('first'); started.resolve(); await new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
  } }));
  const pending = call({ messages, signal: controller.signal, onText() {} }); await started.promise;
  controller.abort(new DOMException('Stopped', 'AbortError')); await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(create.mock.callCount(), 1); assert.equal(ai.isCoolingDown(model_list[0]), false);
});
test('without onText retains the non-stream request path', async () => {
  create.mock.resetCalls(); create.mock.mockImplementation(() => ({ choices: [{ message: { role: 'assistant', content: 'plain' } }] }));
  const result = await call({ messages }); assert.equal(result.choices[0].message.content, 'plain');
  assert.equal(create.mock.calls[0].arguments[0].stream, undefined);
});
