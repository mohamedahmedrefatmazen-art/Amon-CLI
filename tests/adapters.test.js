import { mock, test } from 'node:test';
import assert from 'node:assert/strict';

const request = mock.fn(() => new Promise(() => {}));
mock.module('@google/generative-ai', { namedExports: {
    GoogleGenerativeAI: class {
        getGenerativeModel() { return { generateContent: request }; }
    },
} });
mock.module('@anthropic-ai/sdk', { defaultExport: class {
    messages = { create: request };
} });
const { callGemini } = await import('../services/geminiAdapter.js');
const { callAnthropic } = await import('../services/anthropicAdapter.js');

for (const call of [callGemini, callAnthropic]) {
    test(call.name + ' cancels even when the SDK ignores abort', { timeout: 1500 }, async () => {
        request.mock.resetCalls();
        const controller = new AbortController();
        const pending = call({ messages: [{ role: 'user', content: 'Hello' }], tools: [] },
            'mock', undefined, controller.signal);
        assert.equal(request.mock.calls[0].arguments[1].signal, controller.signal);
        const start = performance.now();
        controller.abort();
        await assert.rejects(pending, { name: 'AbortError' });
        assert.ok(performance.now() - start < 500);
    });
}
