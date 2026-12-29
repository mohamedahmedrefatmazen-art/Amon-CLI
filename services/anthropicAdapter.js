import Anthropic from "@anthropic-ai/sdk";

let anthropicInstance = null;

function getAnthropicClient(apiKey) {
    if (!anthropicInstance) {
        anthropicInstance = new Anthropic({ apiKey });
    }
    return anthropicInstance;
}

// --- Direction 1: YOUR tools -> Anthropic's tool format ---
// Yours: { type: 'function', function: { name, description, parameters } }
// Theirs: { name, description, input_schema }
function convertToolsToAnthropicFormat(tools) {
    return tools.map((t) => ({
        name: t.function.name,
        description: t.function.description,
        input_schema: t.function.parameters,
    }));
}

// --- Direction 2: YOUR messages -> Anthropic's messages + separate system param ---
// Anthropic wants `system` as its OWN top-level field, never inside the
// messages array. It also has no `role: 'tool'` — tool results go back
// as a `role: 'user'` message containing a `tool_result` content block.
function convertMessagesForAnthropic(messages) {
    let system = "";
    const converted = [];

    for (const msg of messages) {
        if (msg.role === "system") {
            system += (system ? "\n\n" : "") + msg.content;
            continue;
        }

        if (msg.role === "tool") {
            // Your tool-result messages become Anthropic tool_result blocks,
            // wrapped in a user-role message.
            converted.push({
                role: "user",
                content: [
                    {
                        type: "tool_result",
                        tool_use_id: msg.tool_call_id,
                        content: String(msg.content ?? ""),
                    },
                ],
            });
            continue;
        }

        if (msg.role === "assistant" && Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
            // Your assistant tool-call messages become Anthropic tool_use blocks.
            const content = [];
            if (msg.content) {
                content.push({ type: "text", text: msg.content });
            }
            for (const tc of msg.tool_calls) {
                content.push({
                    type: "tool_use",
                    id: tc.id,
                    name: tc.function.name,
                    input: JSON.parse(tc.function.arguments),
                });
            }
            converted.push({ role: "assistant", content });
            continue;
        }

        // Plain user/assistant text messages pass through unchanged.
        converted.push({ role: msg.role, content: msg.content });
    }

    return { system, messages: converted };
}

// --- Direction 3: Anthropic's response -> YOUR expected OpenAI-shape ---
// Your runMyAgent expects: response.choices[0].message / .finish_reason
// Anthropic gives you: response.content (array of blocks) / .stop_reason
function convertAnthropicResponseToOpenAIShape(anthropicResponse) {
    const textBlocks = anthropicResponse.content.filter((b) => b.type === "text");
    const toolUseBlocks = anthropicResponse.content.filter((b) => b.type === "tool_use");

    const message = {
        role: "assistant",
        content: textBlocks.length > 0 ? textBlocks.map((b) => b.text).join("\n") : null,
    };

    if (toolUseBlocks.length > 0) {
        message.tool_calls = toolUseBlocks.map((b) => ({
            id: b.id,
            type: "function",
            function: {
                name: b.name,
                arguments: JSON.stringify(b.input),
            },
        }));
    }

    const finish_reason = anthropicResponse.stop_reason === "tool_use" ? "tool_calls" : "stop";

    const result = { model: anthropicResponse.model, choices: [{ message, finish_reason }] };
    if (anthropicResponse.usage) result.usage = {
        prompt_tokens: anthropicResponse.usage.input_tokens,
        completion_tokens: anthropicResponse.usage.output_tokens,
    };
    return result;
}

// --- The actual call, in your existing shape: takes {messages, tools}, returns OpenAI-shaped response ---
async function withIdleLimit(promise, timeoutMs, signal) {
    let timer;
    let abort;
    try {
        const cancelled = new Promise((_, reject) => {
            abort = () => reject(signal.reason ?? new DOMException('Stopped', 'AbortError'));
            signal?.addEventListener('abort', abort, { once: true });
        });
        return await Promise.race([promise, cancelled, new Promise((_, reject) => {
            timer = setTimeout(() => reject(new DOMException('Stream idle timeout', 'TimeoutError')), timeoutMs);
        })]);
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
}

export async function callAnthropic({ messages, tools }, apiKey, model = "claude-sonnet-5", signal, onText, timeoutMs = 45_000) {
    signal?.throwIfAborted();
    const client = getAnthropicClient(apiKey);
    const { system, messages: anthropicMessages } = convertMessagesForAnthropic(messages);
    const anthropicTools = convertToolsToAnthropicFormat(tools);

    const params = {
        model,
        max_tokens: 8000,
        system,
        messages: anthropicMessages,
        tools: anthropicTools,
    };
    if (onText) {
        const stream = await withIdleLimit(Promise.resolve(client.messages.stream(params, { signal })), timeoutMs, signal);
        const iterator = stream[Symbol.asyncIterator]();
        while (true) {
            const next = await withIdleLimit(iterator.next(), timeoutMs, signal);
            if (next.done) break;
            const event = next.value;
            signal?.throwIfAborted();
            if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') onText(event.delta.text);
        }
        return convertAnthropicResponseToOpenAIShape(await withIdleLimit(stream.finalMessage(), timeoutMs, signal));
    }
    const pending = client.messages.create(params, { signal });
    if (!signal) return convertAnthropicResponseToOpenAIShape(await pending);

    const cancelled = Promise.withResolvers();
    const abort = () => cancelled.reject(new DOMException('Stopped', 'AbortError'));
    signal.addEventListener('abort', abort, { once: true });
    try {
        const response = await Promise.race([pending, cancelled.promise]);
        return convertAnthropicResponseToOpenAIShape(response);
    } finally {
        signal.removeEventListener('abort', abort);
    }
}
