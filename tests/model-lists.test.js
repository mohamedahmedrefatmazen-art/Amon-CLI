import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyModels } from '../scripts/check-models.js';
import * as ai from '../services/aiClient.js';

ai.rl.close();
for (const name of ['model_list', 'openrouter_model_list', 'claude_model_list',
    'gemini_model_list', 'deepseek_model_list', 'kimi_model_list']) {
    test(name + ' has unique non-empty model IDs', () => {
        const list = ai[name];
        assert.ok(Array.isArray(list) && list.length > 0);
        assert.ok(list.every(id => typeof id === 'string' && id.trim()));
        assert.equal(new Set(list).size, list.length);
    });
}

test('classifyModels preserves fallback order and deduplicates candidates', () => {
    assert.deepEqual(classifyModels(['b', 'old', 'a'], ['a', 'new', 'b', 'new']), {
        alive: ['b', 'a'], gone: ['old'], candidates: ['new'],
    });
});
