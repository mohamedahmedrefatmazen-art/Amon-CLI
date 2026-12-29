import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

// Keep the provider SDKs and the real config store out of these tests.
const store = { selectedModel: undefined };
const forced = [];
const deleted = [];
mock.module('../services/config-service.js', { exports: {
  getConfig: () => store,
  setConfig: value => Object.assign(store, value),
  deleteConfig: key => { deleted.push(key); delete store[key]; },
} });
mock.module('../services/aiClient.js', { exports: {
  model_list: ['openai/gpt-oss-120b'],
  openrouter_model_list: [],
  claude_model_list: [],
  gemini_model_list: ['gemini-3.1-flash-lite'],
  deepseek_model_list: [],
  kimi_model_list: [],
  getDisabledProviders: () => new Set(),
  isModelUsable: () => true,
  setForcedModel: (provider, name) => forced.push([provider, name]),
  getLastModel: () => null,
} });
for (const [module, names] of Object.entries({
  'services/approvalGate': ['setApprovalHandler', 'acceptAllFileApprovals'],
  'services/clearToken': ['handleClearCommand'],
  'services/usageTracker': ['getStats'],
  'services/clearHistory': ['clearHistory'],
  'services/ai': ['getAbortSignal', 'abortAgent'],
  'services/file-executer': ['getCurrentProjectPath', 'saveSession', 'resolveInsideProject'],
  'kernel/engine': ['AmonKernel'],
  'services/renderMarkdown': ['renderMarkdown'],
})) {
  mock.module(`../${module}.js`, { exports: Object.fromEntries(names.map(name => [name, null])) });
}

const { resolveSavedModel, modelLabel, modelPickerEmptyMessage } = await import('../services/modelSelector.js');
const { restoreSavedModel } = await import('../ink-main.js');

const available = { gemini: ['gemini-3.1-flash-lite'], groq: ['openai/gpt-oss-120b'] };

test('a saved model that still exists is reused', () => {
  assert.deepEqual(resolveSavedModel('groq:openai/gpt-oss-120b', available), {
    model: { provider: 'groq', name: 'openai/gpt-oss-120b', id: 'groq:openai/gpt-oss-120b' },
    notice: null,
  });
});

test('a removed saved model is dropped with a notice', () => {
  assert.deepEqual(resolveSavedModel('gemini:gemma-4-31b-it', available), {
    model: null,
    notice: 'Saved model gemini:gemma-4-31b-it is no longer available; using automatic selection.',
  });
});

test('no saved choice, or the bare schema default, means automatic selection silently', () => {
  for (const saved of [undefined, '', 'default', 'gemini-3.1-flash-lite']) {
    assert.deepEqual(resolveSavedModel(saved, available), { model: null, notice: null });
  }
});

test('the status label prefers the model that really answered', () => {
  assert.equal(modelLabel(null, null), 'auto');
  assert.equal(modelLabel(null, 'groq:openai/gpt-oss-120b'), 'groq:openai/gpt-oss-120b (selected)');
  assert.equal(modelLabel('gemini:gemini-3.1-flash-lite', 'groq:openai/gpt-oss-120b'), 'gemini:gemini-3.1-flash-lite');
});

test('empty model picker has a setup hint and populated picker has no empty message', () => {
  assert.equal(modelPickerEmptyMessage({}), 'No models available. Add a key with amon key setup.');
  assert.equal(modelPickerEmptyMessage({ groq: ['openai/gpt-oss-120b'] }), null);
});

test('startup forces a valid saved model and deletes an invalid one', () => {
  Object.assign(process.env, { GEMINI_API_KEY: 'x', GROQ_API_KEY: 'y' });
  try {
    store.selectedModel = 'groq:openai/gpt-oss-120b';
    assert.deepEqual(restoreSavedModel(), { selected: 'groq:openai/gpt-oss-120b', notice: null });
    assert.deepEqual(forced.at(-1), ['groq', 'openai/gpt-oss-120b']);
    assert.deepEqual(deleted, []);

    store.selectedModel = 'gemini:gemma-4-31b-it';
    const result = restoreSavedModel();
    assert.equal(result.selected, null);
    assert.match(result.notice, /gemma-4-31b-it is no longer available/);
    assert.deepEqual(deleted, ['selectedModel']);
    assert.equal(forced.length, 1);
  } finally {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GROQ_API_KEY;
  }
});
