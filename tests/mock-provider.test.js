import assert from 'node:assert/strict';
import test from 'node:test';
import { createMockProvider, textReply, toolCallReply } from './helpers/mockProvider.js';

test('returns queued tool and text replies in order', async () => {
    const provider = createMockProvider([
        toolCallReply('read', { path: 'file' }, 'call_42'),
        textReply('Done'),
    ]);
    const first = await provider({ messages: [] });
    assert.deepEqual(first.choices[0].message, {
        role: 'assistant',
        content: null,
        tool_calls: [{
            id: 'call_42',
            type: 'function',
            function: { name: 'read', arguments: '{"path":"file"}' },
        }],
    });
    const second = await provider({ messages: [] });
    assert.deepEqual(second.choices[0].message, { role: 'assistant', content: 'Done' });
    assert.equal(second.usage.total_tokens, 0);
});

test('snapshots messages and tools on every call', async () => {
    const provider = createMockProvider([textReply('One'), textReply('Two')]);
    const messages = [{ role: 'user', content: 'original' }];
    const tools = [{ type: 'function', function: { name: 'read' } }];
    const { signal } = new AbortController();
    await provider({ messages, tools, signal });
    messages[0].content = 'changed';
    tools[0].function.name = 'write';
    await provider({ messages, tools, signal });
    assert.equal(provider.calls[0].messages[0].content, 'original');
    assert.equal(provider.calls[0].tools[0].function.name, 'read');
    assert.equal(provider.calls[0].signal, signal);
    assert.deepEqual(provider.calls[1], { messages, tools, signal });
});

test('records and rejects calls after the queue runs out', async () => {
    const provider = createMockProvider([textReply('Only reply')]);
    await provider({ messages: [] });
    await assert.rejects(provider({ messages: [] }), /response queue exhausted on call 2/);
    assert.equal(provider.calls.length, 2);
});
