import chalk from 'chalk';
import readline from 'node:readline';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Groq from 'groq-sdk';
import dotenv from 'dotenv';
import OpenAI from 'openai';
import ollamaSDK from 'ollama'; // Added official SDK
import { getConfig } from './config-service.js';
import { callAnthropic } from './anthropicAdapter.js';
import { callGemini } from './geminiAdapter.js';
import { recordUsage } from './usageTracker.js';

export function loadAmonEnvironment(moduleUrl = import.meta.url) {
    const installDir = path.dirname(fileURLToPath(moduleUrl));
    return dotenv.config({ path: path.resolve(installDir, '..', '.env') });
}

export function getDisabledProviders(config = getConfig()) {
    const envValue = process.env.AMON_DISABLED_PROVIDERS;
    const configured = Array.isArray(config.disabledProviders) ? config.disabledProviders : [];
    const disabled = envValue === undefined ? configured : envValue.split(',');
    return new Set(disabled.map(value => String(value).trim().toLowerCase()).filter(Boolean)
        .map(provider => ['claude', 'anthropic'].includes(provider) ? 'anthropic' : provider));
}

export const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

export const model_list = [
    'openai/gpt-oss-120b',
    'openai/gpt-oss-20b',
    'qwen/qwen3.8-27b',
];
export const openrouter_model_list = [
    '~deepseek/deepseek-v4-flash-latest',
    'deepseek/deepseek-v4-flash-0731',
    'deepseek/deepseek-v4-flash',
    'deepseek/deepseek-v3.2',
    'deepseek/deepseek-v3.2-exp',
    'deepseek/deepseek-chat-v3.1',
    'deepseek/deepseek-r1-0528',
    'deepseek/deepseek-chat-v3-0324',
    'google/gemini-2.5-flash-lite'
];
export const claude_model_list = [
    'claude-sonnet-5',
    'claude-haiku-4-5-20251001',
    'claude-opus-4-8',
];
export const gemini_model_list = [
    'gemini-3.1-flash-lite',
    'gemini-3.5-flash-lite',
    'gemini-3.6-flash',
    'gemini-3-flash-preview'
];
export const deepseek_model_list = [
    'deepseek-v4-flash',
    'deepseek-v4-pro'
];
export const kimi_model_list = [
    'Kimi-K2.4',
    'Kimi-K2.7-Code',
];

// Runtime forced model (set by the model selector UI)
let forcedModel = null;
export const FAILED_MODEL_COOLDOWN_MS = 3 * 60_000;
export const MODEL_CALL_TIMEOUT_MS = 45_000;
const clientOptions = { timeout: MODEL_CALL_TIMEOUT_MS, maxRetries: 0 };
const rejectedProviders = new Map();
const unavailableModels = new Set();
const failedModels = new Map();

export function resetModelHealth() {
    failedModels.clear();
    rejectedProviders.clear();
    unavailableModels.clear();
}

// Picker health excludes session-wide key/model failures, but deliberately
// ignores temporary cooldowns so those models return to the picker.
export function isModelUsable(provider, model) {
    const normalizedProvider = ['claude', 'anthropic'].includes(provider.toLowerCase()) ? 'anthropic' : provider.toLowerCase();
    return !rejectedProviders.has(normalizedProvider) && !unavailableModels.has(`${normalizedProvider}:${model}`);
}

function statusOf(error) {
    return Number(error?.status ?? error?.response?.status);
}

export function classifyFailure(error) {
    const status = statusOf(error);
    if (status === 401 || status === 403) return 'key';
    if (status === 404 || (status === 400 &&
        /decommission|not found|does not exist|model_not_found|no longer supported|deprecated/i.test(error?.message))) {
        return 'model';
    }
    return 'temporary';
}

// Preserve the original bare-name API for Groq callers.
function cooldownId(model) {
    return model.includes(':') ? model : 'groq:' + model;
}

export function markModelFailed(model, now = Date.now()) {
    failedModels.set(cooldownId(model), now);
}

export function isCoolingDown(model, now = Date.now()) {
    const id = cooldownId(model);
    const failedAt = failedModels.get(id);
    if (failedAt === undefined) return false;
    if (now - failedAt < FAILED_MODEL_COOLDOWN_MS) return true;
    failedModels.delete(id);
    return false;
}

export function setForcedModel(provider, name) {
    forcedModel = { provider, name };
}
export function clearForcedModel() {
    forcedModel = null;
}
export function getForcedModel() {
    return forcedModel;
}

function getClients() {
    const config = getConfig();
    const groqKey = config.groqApiKey || process.env.GROQ_API_KEY;
    const openRouterKey = config.openRouterApiKey || process.env.OPENROUTER_API_KEY;
    const anthropicKey = config.anthropicApiKey || process.env.ANTHROPIC_API_KEY;
    const githubToken = config.githubMcpToken || process.env.GITHUB_MCP_TOKEN;
    const figmaToken = config.figmaAccessToken || process.env.FIGMA_ACCESS_TOKEN;
    const geminiKey = config.geminiApiKey || process.env.GEMINI_API_KEY;
    const deepseekKey = config.deepSeekApiKey || process.env.DEEPSEEK_API_KEY;
    const kimiKey = config.kimiApiKey || process.env.KIMI_API_KEY;

    return {
        groq: groqKey ? new Groq({ ...clientOptions, apiKey: groqKey }) : null,
        openrouter: openRouterKey ? new OpenAI({
            ...clientOptions,
            apiKey: openRouterKey,
            baseURL: 'https://openrouter.ai/api/v1',
        }) : null,
        deepseek: deepseekKey ? new OpenAI({
            ...clientOptions,
            apiKey: deepseekKey,
            baseURL: 'https://api.deepseek.com',
        }) : null,
        kimi: kimiKey ? new OpenAI({
            ...clientOptions,
            apiKey: kimiKey,
            baseURL: 'https://api.moonshot.cn/v1',
        }) : null,
        ollama: null, // Disabled by user request
        anthropicKey,
        githubToken,
        figmaToken,
        geminiKey,
        redact(text) {
            for (const key of [groqKey, openRouterKey, anthropicKey, geminiKey, deepseekKey, kimiKey, githubToken, figmaToken]) {
                if (key) text = text.replaceAll(key, '[redacted]');
            }
            return text.replace(/(bearer\s+|(?:api[_-]?key|key|token)=)[^\s&]+/gi, '$1[redacted]');
        }
    };
}

export function sanitizeAssistantMessage(msg) {
    const clean = { role: msg.role, content: msg.content ?? null };
    if (Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
        clean.tool_calls = msg.tool_calls;
    }
    // Preserve native Gemini parts so the adapter can reuse the original turn
    // structure instead of re-building it from OpenAI-format fields (which can
    // produce an invalid mixed text+functionCall turn that Gemini rejects).
    if (Array.isArray(msg._geminiParts) && msg._geminiParts.length > 0) {
        clean._geminiParts = msg._geminiParts;
    }
    return clean;
}

export function pruneContext(messages, maxMessages = 20) {
    if (messages.length <= maxMessages) return messages;

    const systemMessage = messages[0];
    let start = Math.max(1, messages.length - maxMessages + 1);
    // The limit is soft: include the entire exchange if the cut lands on a result.
    while (start > 1 && messages[start]?.role === 'tool') start--;
    const recentMessages = messages.slice(start);

    return [systemMessage, ...recentMessages];
}

// Helper to wrap Ollama calls to mimic OpenAI response format
async function callOllama(messages, model) {
    const formattedMessages = messages
        .filter(msg => msg && msg.role !== 'tool')
        .map(msg => ({
            role: msg.role === 'developer' ? 'system' : (msg.role || 'user'),
            content: typeof msg.content === 'string' ? msg.content : (msg.content ? JSON.stringify(msg.content) : '')
        }));

    const response = await ollamaSDK.chat({
        model: model,
        messages: formattedMessages,
        options: {
            num_gpu: 0,   // Force 100% CPU execution (prevents GPU VRAM/runner crash)
            num_ctx: 4096 // Manageable context window
        }
    });

    return {
        choices: [{
            message: {
                role: 'assistant',
                content: response.message?.content || ''
            }
        }],
        usage: {
            prompt_tokens: response.prompt_eval_count || 0,
            completion_tokens: response.eval_count || 0
        }
    };
}

// Wrap one active engine run in beginTask() and endTask() (in finally).
// Responses always identify the answering provider:model in _amonModel.
// Within a task, a change adds _amonModelWarning and calls the synchronous
// listener(warning, previous, current). Pass null to unregister it.
let activeTask = null;
let onModelChange = null;

export function beginTask() {
    activeTask = { model: null };
}

export function endTask() {
    activeTask = null;
}

export function setModelChangeListener(fn) {
    onModelChange = fn;
}

// provider:model of the most recent successful answer, for the status line.
let lastModel = null;

export function getLastModel() {
    return lastModel;
}

function answered(task, res, provider, model) {
    const current = provider + ':' + model;
    lastModel = current;
    const result = { ...res, _amonModel: current };
    if (!task || task !== activeTask) return result;

    const previous = task.model?.id;
    task.model = { provider, name: model, id: current };
    if (previous && previous !== current) {
        result._amonModelWarning = 'Model changed from ' + previous + ' to ' + current;
        try {
            onModelChange?.(result._amonModelWarning, previous, current);
        } catch {
            // A UI listener failure must never trigger provider fallback.
        }
    }
    return result;
}

export class AllModelsFailedError extends Error {
    constructor(detail) {
        super('All models failed. ' + (detail ? 'Last error: ' + detail : 'No models available to try.'));
        this.name = 'AllModelsFailedError';
    }
}

const tiers = [
    ['groq', 'Groq', model_list],
    ['openrouter', 'OpenRouter', openrouter_model_list],
    ['anthropic', 'Anthropic', claude_model_list],
    ['gemini', 'Gemini', gemini_model_list],
    ['deepseek', 'DeepSeek', deepseek_model_list],
    ['kimi', 'Kimi', kimi_model_list],
];

// Bound the wait even when an SDK ignores cancellation.
async function withDeadline(call, signal, timeoutMs) {
    const controller = new AbortController();
    const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    const deadline = Promise.withResolvers();
    const timer = setTimeout(() => {
        const error = new DOMException('timeout', 'TimeoutError');
        deadline.reject(error);
        controller.abort(error);
    }, timeoutMs);
    try {
        return await Promise.race([call(combined), deadline.promise]);
    } finally {
        clearTimeout(timer);
    }
}

export async function createChatCompletionWithFallback({
    messages, tools, signal, onText, now = Date.now, timeoutMs = MODEL_CALL_TIMEOUT_MS,
}) {
    signal?.throwIfAborted();
    const task = activeTask;
    const request = { messages: pruneContext(messages), tools };
    const clients = getClients();
    const disabledProviders = getDisabledProviders();
    const configured = tiers.filter(([provider]) => !disabledProviders.has(provider) && (clients[provider] || clients[provider + 'Key']));
    if (!configured.length) {
        console.log(chalk.yellow('No API keys configured.'));
        return {
            choices: [{
                message: { content: 'No API keys configured. Please set them using the configuration command.' }
            }]
        };
    }

    function invoke(provider, model, callSignal, textCallback) {
        if (provider === 'anthropic') return callAnthropic(request, clients.anthropicKey, model, callSignal, textCallback, timeoutMs);
        if (provider === 'gemini') return callGemini(request, clients.geminiKey, model, callSignal, textCallback, timeoutMs);
        if (provider === 'ollama') return callOllama(request.messages, model);
        return clients[provider].chat.completions.create({ ...request, model, ...(onText ? { stream: true, stream_options: { include_usage: true } } : {}) }, { signal: callSignal });
    }

    let lastError;
    const selected = forcedModel;
    const preferred = selected ?? task?.model;
    const attempts = [...configured];
    if (preferred) {
        const provider = preferred.provider === 'claude' ? 'anthropic' : preferred.provider;
        const tier = configured.find(([id]) => id === provider);
        if (tier || provider === 'ollama') {
            attempts.unshift([provider, tier?.[1] ?? 'Ollama', [preferred.name], true]);
        } else if (selected) {
            clearForcedModel();
        }
    }

    for (const [provider, label, models, firstChoice] of attempts) {
        let announced = false;
        for (const model of models) {
            signal?.throwIfAborted();
            const id = provider + ':' + model;
            const forced = firstChoice && selected;
            if (rejectedProviders.has(provider) || unavailableModels.has(id)) {
                if (forced) clearForcedModel();
                if (rejectedProviders.has(provider)) break;
                continue;
            }
            if (!forced && isCoolingDown(id, now())) continue;
            if (forced) console.log(chalk.cyan(clients.redact('Using selected model: ' + id)));
            if (!firstChoice && !announced && provider !== 'groq') {
                console.log(chalk.magenta('Trying ' + label + '...'));
                announced = true;
            }
            let streamed = false;
            try {
                const streamText = onText ? delta => { if (delta) { streamed = true; onText(delta); } } : undefined;
                let res;
                if (!onText) res = await withDeadline(s => invoke(provider, model, s), signal, timeoutMs);
                else if (provider === 'anthropic' || provider === 'gemini') {
                    // Provider adapters consume their event stream and expose text as it arrives.
                    res = await invoke(provider, model, signal, streamText);
                } else {
                    const stream = await withDeadline(s => invoke(provider, model, s), signal, timeoutMs);
                    const assembled = new Map();
                    const textParts = [];
                    let role = 'assistant';
                    let usage;
                    let finish_reason;
                    const iterator = stream[Symbol.asyncIterator]();
                    while (true) {
                        const next = await withDeadline(() => iterator.next(), signal, timeoutMs);
                        if (next.done) break;
                        const chunk = next.value;
                        signal?.throwIfAborted();
                        const choice = chunk.choices?.[0];
                        const delta = choice?.delta;
                        if (delta?.role) role = delta.role;
                        if (delta?.content) { textParts.push(delta.content); streamText(delta.content); }
                        if (choice?.finish_reason) finish_reason = choice.finish_reason;
                        for (const call of delta?.tool_calls ?? []) {
                            const item = assembled.get(call.index) ?? { id: '', type: 'function', function: { name: '', arguments: '' } };
                            if (call.id) item.id = call.id;
                            if (call.function?.name) item.function.name += call.function.name;
                            if (call.function?.arguments) item.function.arguments += call.function.arguments;
                            assembled.set(call.index, item);
                        }
                        if (chunk.usage) usage = { prompt_tokens: chunk.usage.prompt_tokens, completion_tokens: chunk.usage.completion_tokens };
                    }
                    const message = { role, content: textParts.length ? textParts.join('') : null };
                    res = { choices: [{ message, ...(finish_reason ? { finish_reason } : {}) }], usage };
                    const calls = [...assembled.entries()].sort((a, b) => a[0] - b[0]).map(([, call]) => call);
                    if (calls.length) res.choices[0].message.tool_calls = calls;
                }
                signal?.throwIfAborted();
                recordUsage({ model, provider, inputTokens: res.usage?.prompt_tokens, outputTokens: res.usage?.completion_tokens });
                return answered(task, res, provider, model);
            } catch (error) {
                if (signal?.aborted) throw error;
                if (onText && streamed) onText(null);
                const kind = classifyFailure(error);
                const status = statusOf(error);
                const message = String(error?.message || error || 'Unknown error');
                const timeout = /timeout|timed out/i.test(error?.name + ' ' + message);
                const reason = status || (timeout ? 'timeout' : 'request error');
                const prefix = status && !message.startsWith(String(status)) ? status + ' ' : '';
                const detail = kind === 'key' ? status + ' key rejected' : prefix + message;
                lastError = clients.redact(detail + ' (' + id + ')');
                if (kind === 'key') {
                    if (!rejectedProviders.has(provider)) {
                        rejectedProviders.set(provider, lastError);
                        console.log(chalk.yellow(label + ' key was rejected (' + status + '). Skipping ' + label + ' for this session. Update the key with the configure command.'));
                    }
                } else if (kind === 'model') {
                    unavailableModels.add(id);
                } else {
                    markModelFailed(id, now());
                }
                if (forced) {
                    clearForcedModel();
                    console.log(chalk.yellow('Selected model failed: ' + lastError + '. Clearing selection and falling back to auto chain...'));
                } else {
                    console.log(chalk.yellow(clients.redact(label + ' Model ' + model + ' failed (' + reason + '), trying next model')));
                }
            }
        }
    }
    if (!lastError && configured.every(([provider]) => rejectedProviders.has(provider))) {
        lastError = rejectedProviders.get(configured.at(-1)[0]);
    }
    throw new AllModelsFailedError(lastError);
}
