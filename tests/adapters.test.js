import { mock, test } from 'node:test';
import assert from 'node:assert/strict';

let geminiResponse = { candidates: [{ content: { parts: [] } }] };
let geminiStream;
const request = mock.fn(() => new Promise(() => {}));
mock.module('@google/generative-ai', { namedExports: {
    GoogleGenerativeAI: class {
        getGenerativeModel() { return {
            generateContent: request,
            generateContentStream: mock.fn(async () => geminiStream),
        }; }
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

test('Gemini preserves thought signatures on tool calls and sends them back in history', async () => {
    request.mock.mockImplementation(async () => ({ response: geminiResponse }));
    geminiResponse = { candidates: [{ content: { parts: [{ functionCall: { name: 'lookup', args: { q: 'x' } }, thoughtSignature: 'sig-123' }] } }] };
    const first = await callGemini({ messages: [{ role: 'user', content: 'find' }], tools: [] }, 'mock');
    const toolCall = first.choices[0].message.tool_calls[0];
    assert.equal(toolCall.thought_signature, 'sig-123');

    await callGemini({ messages: [
        { role: 'assistant', content: null, tool_calls: [toolCall] },
        { role: 'tool', tool_call_id: toolCall.id, name: 'lookup', content: 'ok' },
    ], tools: [] }, 'mock');
    const sent = request.mock.calls.at(-1).arguments[0].contents[0].parts[0];
    assert.equal(sent.thoughtSignature, 'sig-123');
    assert.deepEqual(sent.functionCall, { name: 'lookup', args: { q: 'x' } });
});

test('Gemini streaming retains thought signatures and unsigned calls remain supported', async () => {
    const parts = [{ functionCall: { name: 'lookup', args: {} }, thoughtSignature: 'stream-sig' }];
    geminiStream = {
        stream: (async function* () { yield { candidates: [{ content: { parts } }] }; })(),
        response: Promise.resolve({ candidates: [{ content: { parts } }] }),
    };
    const streamed = await callGemini({ messages: [{ role: 'user', content: 'find' }], tools: [] }, 'mock', undefined, undefined, () => {});
    assert.equal(streamed.choices[0].message.tool_calls[0].thought_signature, 'stream-sig');

    geminiResponse = { candidates: [{ content: { parts: [{ functionCall: { name: 'lookup', args: {} } }] } }] };
    const unsigned = await callGemini({ messages: [{ role: 'user', content: 'find' }], tools: [] }, 'mock');
    assert.equal(Object.hasOwn(unsigned.choices[0].message.tool_calls[0], 'thought_signature'), false);
});
