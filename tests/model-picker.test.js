import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

const config = {};
const disabled = new Set();
const unhealthy = new Set();
for (const name of ['GROQ_API_KEY', 'OPENROUTER_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'DEEPSEEK_API_KEY', 'KIMI_API_KEY']) {
  delete process.env[name];
}
mock.module('../services/config-service.js', { exports: { getConfig: () => config } });
mock.module('../services/aiClient.js', { exports: {
  model_list: ['groq-live', 'groq-deleted', 'groq-cooling'],
  openrouter_model_list: ['or-live'],
  claude_model_list: ['claude-live'],
  gemini_model_list: ['gemini-live'],
  deepseek_model_list: ['deepseek-live'],
  kimi_model_list: ['kimi-live'],
  getDisabledProviders: () => disabled,
  isModelUsable: (provider, model) => !unhealthy.has(`${provider}:${model}`)
    && !unhealthy.has(`${provider}:*`),
} });
const { getAvailableModels } = await import('../services/modelSelector.js');

test('picker requires a key, respects disabled providers and never includes Ollama', () => {
  Object.assign(config, { groqApiKey: 'present', anthropicApiKey: 'present' });
  disabled.add('anthropic');
  try {
    const models = getAvailableModels();
    assert.deepEqual(Object.keys(models), ['groq']);
    assert.equal('ollama' in models, false);
    assert.deepEqual(models.groq, ['groq-live', 'groq-deleted', 'groq-cooling']);
  } finally {
    delete config.groqApiKey;
    delete config.anthropicApiKey;
    disabled.clear();
  }
});

test('picker hides deleted models and rejected providers while retaining cooling models', () => {
  config.groqApiKey = 'present';
  config.openRouterApiKey = 'present';
  unhealthy.add('groq:groq-deleted');
  unhealthy.add('openrouter:*');
  try {
    const models = getAvailableModels();
    assert.deepEqual(models.groq, ['groq-live', 'groq-cooling']);
    assert.equal('openrouter' in models, false);
  } finally {
    delete config.groqApiKey;
    delete config.openRouterApiKey;
    unhealthy.clear();
  }
});
