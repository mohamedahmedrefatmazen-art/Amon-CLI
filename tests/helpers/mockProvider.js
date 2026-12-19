// In a test, before dynamically importing the caller:
// const provider = createMockProvider([textReply('Done')]);
// mock.module('../services/aiClient.js', {
//     namedExports: { createChatCompletionWithFallback: provider },
// });
export function createMockProvider(responses) {
    const queue = [...responses];
    async function provider({ messages, tools, signal }) {
        provider.calls.push({ ...structuredClone({ messages, tools }), signal });
        if (!queue.length) {
            throw new Error(`Mock provider response queue exhausted on call ${provider.calls.length}`);
        }
        return queue.shift();
    }
    provider.calls = [];
    return provider;
}

export function textReply(content) {
    return {
        choices: [{ message: { role: 'assistant', content } }],
        usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
    };
}

export function toolCallReply(name, args, id = 'call_1') {
    const reply = textReply(null);
    reply.choices[0].message.tool_calls = [{
        id,
        type: 'function',
        function: { name, arguments: JSON.stringify(args) },
    }];
    return reply;
}
