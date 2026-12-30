import { GoogleGenerativeAI } from "@google/generative-ai";

let genAI = null;

function getGeminiClient(apiKey) {
    if (!genAI) {
        genAI = new GoogleGenerativeAI(apiKey);
    }
    return genAI;
}

// 1. Convert your tools to Gemini's format (functionDeclarations)
function convertToolsToGeminiFormat(tools) {
    if (!tools || tools.length === 0) return [];
    return [{
        functionDeclarations: tools.map(t => ({
            name: t.function.name,
            description: t.function.description,
            parameters: t.function.parameters
        }))
    }];
}

// 2. Convert messages to Gemini's history format
// Gemini roles are "user" and "model".
// System prompt is separated.
function convertMessagesForGemini(messages) {
    let systemInstruction = "";
    const history = [];

    for (const msg of messages) {
        if (msg.role === "system") {
            systemInstruction += (systemInstruction ? "\n\n" : "") + msg.content;
            continue;
        }

        if (msg.role === "tool" || msg.role === "function") {
            history.push({
                role: "user",
                parts: [{
                    functionResponse: {
                        name: msg.name || msg.tool_call_id || "unknown", 
                        response: { content: msg.content }
                    }
                }]
            });
            continue;
        }

        if (msg.role === "assistant") {
            if (msg._geminiParts) {
                history.push({ role: "model", parts: msg._geminiParts });
                continue;
            }

            const parts = [];
            if (msg.content) parts.push({ text: msg.content });
            
            if (msg.tool_calls) {
                for (const tc of msg.tool_calls) {
                    const args = typeof tc.function.arguments === 'string' 
                        ? JSON.parse(tc.function.arguments) 
                        : tc.function.arguments;
                    parts.push({
                        functionCall: {
                            name: tc.function.name,
                            args
                        },
                        ...(tc.thought_signature ? { thoughtSignature: tc.thought_signature } : {})
                    });
                }
            }
            history.push({ role: "model", parts: parts.length > 0 ? parts : [{ text: "" }] });
            continue;
        }

        // Plain User messages
        history.push({ role: "user", parts: [{ text: msg.content }] });
    }

    return { systemInstruction, history };
}

// 3. Convert Gemini response back to OpenAI shape
function convertGeminiResponseToOpenAIShape(response) {
    if (!response || !response.candidates || response.candidates.length === 0) {
        console.error("Gemini response candidates is missing or empty:", JSON.stringify(response));
        throw new Error("Invalid Gemini response format (candidates empty)");
    }
    const candidate = response.candidates[0];
    if (!candidate.content) {
        console.error("Gemini candidate content is missing:", JSON.stringify(candidate));
        throw new Error("Invalid Gemini response format (candidate content missing)");
    }
    const message = {
        role: "assistant",
        content: null,
        _geminiParts: candidate?.content?.parts || []
    };

    const parts = candidate?.content?.parts || [];
    const textParts = parts.filter(p => typeof p.text === 'string');
    if (textParts.length) message.content = textParts.map(p => p.text).join('');

    const functionCalls = parts.filter(p => p.functionCall);
    if (functionCalls.length > 0) {
        message.tool_calls = functionCalls.map((fc, index) => ({
            id: `call_${Date.now()}_${index}`,
            type: "function",
            function: {
                name: fc.functionCall.name,
                arguments: JSON.stringify(fc.functionCall.args || {}),
            },
            ...(fc.thoughtSignature ? { thought_signature: fc.thoughtSignature } : {}),
        }));
    }

    const finish_reason = functionCalls.length > 0 ? "tool_calls" : "stop";

    return { choices: [{ message, finish_reason }] };
}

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

export async function callGemini({ messages, tools }, apiKey, model = "gemini-3.1-flash-lite", signal, onText, timeoutMs = 45_000) {
    signal?.throwIfAborted();
    const client = getGeminiClient(apiKey);
    const { systemInstruction, history } = convertMessagesForGemini(messages);
    
    const modelInstance = client.getGenerativeModel({ 
        model,
        systemInstruction: systemInstruction ? { text: systemInstruction } : undefined
    });
    const geminiTools = convertToolsToGeminiFormat(tools);
    if (onText) {
        const stream = await withIdleLimit(modelInstance.generateContentStream({
            contents: history,
            tools: geminiTools.length > 0 ? geminiTools : undefined,
        }, { signal }), timeoutMs, signal);
        const parts = [];
        const iterator = stream.stream[Symbol.asyncIterator]();
        while (true) {
            const next = await withIdleLimit(iterator.next(), timeoutMs, signal);
            if (next.done) break;
            const chunk = next.value;
            signal?.throwIfAborted();
            const candidateParts = chunk.candidates?.[0]?.content?.parts ?? [];
            parts.push(...candidateParts);
            for (const part of candidateParts) if (part.text) onText(part.text);
        }
        const finalResponse = await stream.response;
        const finalParts = finalResponse.candidates?.[0]?.content?.parts ?? parts;
        const result = convertGeminiResponseToOpenAIShape({ ...finalResponse, candidates: finalResponse.candidates?.length ? finalResponse.candidates : [{ content: { parts: finalParts } }] });
        const usage = finalResponse.usageMetadata;
        if (usage) result.usage = { prompt_tokens: usage.promptTokenCount, completion_tokens: usage.candidatesTokenCount };
        return result;
    }
    const request = modelInstance.generateContent({
        contents: history,
        tools: geminiTools.length > 0 ? geminiTools : undefined,
    }, { signal });
    const pending = request.then(result => result.response);
    if (!signal) return convertGeminiResponseToOpenAIShape(await pending);

    const cancelled = Promise.withResolvers();
    const abort = () => cancelled.reject(new DOMException('Stopped', 'AbortError'));
    signal.addEventListener('abort', abort, { once: true });
    try {
        const response = await Promise.race([pending, cancelled.promise]);
        return convertGeminiResponseToOpenAIShape(response);
    } finally {
        signal.removeEventListener('abort', abort);
    }
}
