import assert from 'node:assert/strict';
import { after, beforeEach, mock, test } from 'node:test';
import { stripVTControlCharacters } from 'node:util';

for (const name of ['GITHUB_MCP_TOKEN', 'FIGMA_ACCESS_TOKEN', 'GROQ_API_KEY', 'OPENROUTER_API_KEY',
  'ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'DEEPSEEK_API_KEY', 'KIMI_API_KEY']) delete process.env[name];
mock.module('dotenv', { exports: { default: { config() {} } } });
let config, respond, calls, options, logs;
mock.module('../services/config-service.js', { exports: { getConfig: () => config } });
mock.module('../services/usageTracker.js', { exports: { recordUsage() {} } });
class Client {
  constructor(opts) {
    options.push(opts);
    this.chat = { completions: { create: ({ model }, { signal }) => {
      calls.push(model);
      return respond(model, signal);
    } } };
  }
}
for (const sdk of ['groq-sdk', 'openai']) mock.module(sdk, { exports: { default: Client } });
for (const name of ['Gemini', 'Anthropic']) {
  mock.module('../services/' + name.toLowerCase() + 'Adapter.js', {
    exports: { ['call' + name]: (request, key, model, signal) => {
      calls.push(model);
      return respond(model, signal);
    } },
  });
}
const ai = await import('../services/aiClient.js');
after(() => ai.rl.close());
beforeEach(t => {
  ai.resetModelHealth();
  ai.clearForcedModel();
  config = { groqApiKey: 'mock-secret' };
  calls = [];
  options = [];
  logs = [];
  t.mock.method(console, 'log', line => logs.push(stripVTControlCharacters(line)));
});
const [a, b] = ai.model_list;
const router = ai.openrouter_model_list[0];
const request = opts => ai.createChatCompletionWithFallback({ messages: [], ...opts });
function fail(status, message = 'mock-secret') {
  throw Object.assign(new Error(message), { status });
}

test('401 warns once and skips Groq across requests', async () => {
  config.openRouterApiKey = 'router';
  respond = model => model === a ? fail(401) : {};
  await request();
  await request();
  assert.deepEqual(calls, [a, router, router]);
  assert.deepEqual(logs.filter(s => s.includes('key was rejected')), [
    'Groq key was rejected (401). Skipping Groq for this session. Update the key with the configure command.',
  ]);
  assert.doesNotMatch(logs.join(' '), /mock-secret|Claude|Gemini|DeepSeek|Kimi/);
});

test('forced 403 clears selection and retains a safe last error across requests', async () => {
  ai.setForcedModel('groq', b);
  respond = () => fail(403);
  for (let i = 0; i < 2; i++) {
    await assert.rejects(request(), { message: 'All models failed. Last error: 403 key rejected (groq:' + b + ')' });
    assert.equal(ai.getForcedModel(), null);
  }
  assert.deepEqual(calls, [b]);
  assert.doesNotMatch(logs.join(' '), /mock-secret/);
});

for (const status of [400, 404, 429]) {
  test(status + ' applies the correct skip duration', async () => {
    respond = () => calls.length === 1 ? fail(status, status === 400 ? 'Decommissioned' : 'error') : {};
    for (const time of [0, 179999, 180001]) await request({ now: () => time });
    assert.deepEqual(calls, [a, b, b, status === 429 ? a : b]);
    assert.ok(logs.some(line => line.includes('(' + status + ')')));
  });
}

test('forced deleted model does not block the same name on another provider', async () => {
  config.openRouterApiKey = 'router';
  ai.setForcedModel('openrouter', a);
  respond = () => calls.length === 1 ? fail(404) : {};
  await request();
  assert.equal(ai.getForcedModel(), null);
  ai.setForcedModel('openrouter', a);
  await request();
  assert.deepEqual(calls, [a, a, a]);
  assert.equal(ai.getForcedModel(), null);
});

for (const provider of ['groq', 'gemini', 'anthropic']) {
  test(provider + ' hangs only until deadline and leaves user signal intact', async () => {
    config = { [provider + 'ApiKey']: 'mock-secret' };
    const controller = new AbortController();
    let first;
    respond = (model, signal) => {
      if (first) return {};
      first = signal;
      return new Promise(() => {});
    };
    await request({ timeoutMs: 10, signal: controller.signal });
    assert.equal(first.aborted, true);
    assert.equal(controller.signal.aborted, false);
    assert.equal(calls.length, 2);
    assert.equal(ai.isCoolingDown(provider + ':' + calls[0]), true);
    assert.ok(logs.some(line => line.includes('(timeout)')));
  });
}

test('only user cancellation stops fallback and leaves health unchanged', async () => {
  const controller = new AbortController();
  respond = () => {
    controller.abort();
    fail(401);
  };
  await assert.rejects(request({ signal: controller.signal }), { status: 401 });
  respond = model => {
    if (model === a) throw new DOMException('SDK cancelled', 'AbortError');
    return {};
  };
  await request();
  assert.deepEqual(calls, [a, a, b]);
});

test('all compatible clients disable retries and use a 45 second timeout', async () => {
  Object.assign(config, { openRouterApiKey: 'router', deepSeekApiKey: 'deep', kimiApiKey: 'kimi' });
  respond = () => ({});
  await request();
  assert.equal(ai.MODEL_CALL_TIMEOUT_MS, 45000);
  assert.equal(options.length, 4);
  for (const opts of options) {
    assert.equal(opts.timeout, ai.MODEL_CALL_TIMEOUT_MS);
    assert.equal(opts.maxRetries, 0);
  }
});
