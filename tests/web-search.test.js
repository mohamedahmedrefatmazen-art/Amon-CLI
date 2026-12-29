import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

let configuredKey = 'test-secret-key';
mock.module('../services/config-service.js', { exports: { getConfig: () => ({ geminiApiKey: configuredKey }) } });
mock.module('../services/aiClient.js', { exports: { gemini_model_list: ['first-model', 'second-model'] } });
const { webSearch } = await import('../services/webSearch.js');

const ok = body => ({ ok: true, status: 200, json: async () => body });
const fail = status => ({ ok: false, status, text: async () => 'request failed' });

test('sends Gemini Google Search request and returns deduplicated capped sources without key', async t => {
  let request;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    request = { url, options };
    return ok({ candidates: [{ content: { parts: [{ text: 'A short answer.' }] }, groundingMetadata: { groundingChunks: [
      { web: { title: 'One', uri: 'https://example.com/1' } },
      { web: { title: 'One duplicate', uri: 'https://example.com/1' } },
      { web: { title: 'Two', uri: 'https://example.com/2' } },
      { web: { title: 'Three', uri: 'https://example.com/3' } },
    ] } }] });
  });
  const log = t.mock.method(console, 'log', () => {});
  const result = await webSearch({ query: 'latest release', max_results: 2 });
  assert.match(request.url, /models\/first-model:generateContent$/);
  assert.equal(request.options.headers['x-goog-api-key'], 'test-secret-key');
  const body = JSON.parse(request.options.body);
  assert.equal(body.contents[0].parts[0].text, 'latest release Answer briefly with facts and dates.');
  assert.deepEqual(body.tools, [{ google_search: {} }]);
  assert.match(result, /A short answer\.[\s\S]*Sources:\n- One https:\/\/example\.com\/1\n- Two https:\/\/example\.com\/2/);
  assert.doesNotMatch(result, /test-secret-key/);
  assert.equal(log.mock.calls[0].arguments[0], 'Searching online: latest release');
});

test('falls back on 429 and 404 and reports final failure', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    calls.push(url);
    return calls.length === 1 ? fail(429) : ok({ candidates: [{ content: { parts: [{ text: 'fallback' }] } }] });
  });
  assert.match(await webSearch({ query: 'question' }), /fallback/);
  assert.equal(calls.length, 2);

  calls.length = 0;
  t.mock.method(globalThis, 'fetch', async url => { calls.push(url); return fail(calls.length === 1 ? 429 : 404); });
  const result = await webSearch({ query: 'question' });
  assert.match(result, /Error: web search failed: 404 .*\(second-model\)/);
});

test('reports missing key without fetching', async t => {
  configuredKey = '';
  const original = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  const fetch = t.mock.method(globalThis, 'fetch', async () => assert.fail('fetch must not run'));
  assert.equal(await webSearch({ query: 'question' }), 'Error: web_search needs a Gemini key. Add it with amon key setup.');
  assert.equal(fetch.mock.callCount(), 0);
  if (original !== undefined) process.env.GEMINI_API_KEY = original;
  configuredKey = 'test-secret-key';
});
