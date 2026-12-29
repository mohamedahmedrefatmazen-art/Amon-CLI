import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

let configuredKey = 'test-secret-key';
mock.module('../services/config-service.js', { exports: { getConfig: () => ({ openRouterApiKey: configuredKey }) } });
mock.module('../services/aiClient.js', { exports: { openrouter_model_list: ['first-model', 'second-model', 'third-model'] } });
const { webSearch } = await import('../services/webSearch.js');

const ok = body => ({ ok: true, status: 200, json: async () => body });
const fail = status => ({ ok: false, status, json: async () => ({}) });
const cite = (title, url) => ({ type: 'url_citation', url_citation: { title, url } });

test('sends an OpenRouter web search request and returns deduplicated capped sources without key', async t => {
  let request;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    request = { url, options };
    return ok({ choices: [{ message: { content: 'A short answer.', annotations: [
      cite('One', 'https://example.com/1'),
      cite('One duplicate', 'https://example.com/1'),
      cite('Two', 'https://example.com/2'),
      cite('Three', 'https://example.com/3'),
    ] } }] });
  });
  const log = t.mock.method(console, 'log', () => {});
  const result = await webSearch({ query: 'latest release', max_results: 2 });
  assert.equal(request.url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(request.options.headers.authorization, 'Bearer test-secret-key');
  const body = JSON.parse(request.options.body);
  assert.equal(body.model, 'first-model');
  assert.equal(body.messages[0].content, 'latest release Answer briefly with facts and dates.');
  assert.deepEqual(body.plugins, [{ id: 'web', max_results: 2 }]);
  assert.match(result, /A short answer\.[\s\S]*Sources:\n- One https:\/\/example\.com\/1\n- Two https:\/\/example\.com\/2$/);
  assert.doesNotMatch(result, /test-secret-key/);
  assert.equal(log.mock.calls[0].arguments[0], 'Searching online: latest release');
});

test('falls back to the second model only, and reports the final failure', async t => {
  t.mock.method(console, 'log', () => {});
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(JSON.parse(options.body).model);
    return calls.length === 1 ? fail(429) : ok({ choices: [{ message: { content: 'fallback' } }] });
  });
  assert.match(await webSearch({ query: 'question' }), /fallback[\s\S]*No web sources returned\./);
  assert.deepEqual(calls, ['first-model', 'second-model']);

  calls.length = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => { calls.push(JSON.parse(options.body).model); return fail(calls.length === 1 ? 429 : 503); });
  assert.equal(await webSearch({ query: 'question' }), 'Error: web search failed: 503 (second-model)');
  assert.deepEqual(calls, ['first-model', 'second-model']);
});

test('a rejected key stops at once with a clear error', async t => {
  t.mock.method(console, 'log', () => {});
  const fetch = t.mock.method(globalThis, 'fetch', async () => fail(401));
  assert.equal(await webSearch({ query: 'question' }), 'Error: web search failed: the OpenRouter key was rejected (401).');
  assert.equal(fetch.mock.callCount(), 1);
});

test('Esc stops the search without trying the next model', async t => {
  t.mock.method(console, 'log', () => {});
  const controller = new AbortController();
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    controller.abort();
    throw new DOMException('aborted', 'AbortError');
  });
  assert.equal(await webSearch({ query: 'question' }, { signal: controller.signal }), 'Web search cancelled by user.');
  assert.equal(fetch.mock.callCount(), 1);
});

test('reports missing key without fetching', async t => {
  configuredKey = '';
  const original = process.env.OPENROUTER_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
  const fetch = t.mock.method(globalThis, 'fetch', async () => assert.fail('fetch must not run'));
  try {
    assert.equal(await webSearch({ query: 'question' }), 'Error: web_search needs an OpenRouter key. Add it with amon key setup.');
    assert.equal(fetch.mock.callCount(), 0);
  } finally {
    if (original !== undefined) process.env.OPENROUTER_API_KEY = original;
    configuredKey = 'test-secret-key';
  }
});
