import chalk from 'chalk';
import readline from 'node:readline';
import Groq from 'groq-sdk';
import dotenv from 'dotenv';
import OpenAI from 'openai';
import ollamaSDK from 'ollama'; // Added official SDK
import { getConfig } from './config-service.js';
import { callAnthropic } from './anthropicAdapter.js';
import Anthropic from '@anthropic-ai/sdk';
import { callGemini } from './geminiAdapter.js';
import { recordUsage } from './usageTracker.js';

dotenv.config();

export const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

export const model_list = [
    'openai/gpt-oss-120b',
    'llama-3.3-70b-versatile',
    'openai/gpt-oss-20b',
    'qwen/qwen3.6-27b',
    'llama-3.1-8b-instant',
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
    'anthropic/claude-3-haiku',
    'google/gemini-2.5-flash-lite'
];
export const claude_model_list = [
    'claude-sonnet-5',
    'claude-haiku-4-5-20251001',
    'claude-opus-4-8',
];
export const gemini_model_list = [
    'gemini-3-flash-preview',
    'gemma-4-31b-it',
    'gemini-3.5-flash',
    'gemini-3.1-flash-lite',
    'gemma-4-26b-a4b-it',
    'gemini-3.6-flash'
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
let lastSuccessfulModel = null; // Cache last successful model
export const FAILED_MODEL_COOLDOWN_MS = 3 * 60_000;
const failedModels = new Map();

export function markModelFailed(model, now = Date.now()) {
    failedModels.set(model, now);
}

export function isCoolingDown(model, now = Date.now()) {
    const failedAt = failedModels.get(model);
    if (failedAt === undefined) return false;
    if (now - failedAt < FAILED_MODEL_COOLDOWN_MS) return true;
    failedModels.delete(model);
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
        groq: groqKey ? new Groq({ apiKey: groqKey }) : null,
        openrouter: openRouterKey ? new OpenAI({
            apiKey: openRouterKey,
            baseURL: 'https://openrouter.ai/api/v1',
        }) : null,
        anthropic: anthropicKey ? new Anthropic({ apiKey: anthropicKey }) : null,
        deepseek: deepseekKey ? new OpenAI({
            apiKey: deepseekKey,
            baseURL: 'https://api.deepseek.com',
        }) : null,
        kimi: kimiKey ? new OpenAI({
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

function answered(task, res, provider, model) {
    const current = provider + ':' + (res.model || model);
    const result = { ...res, _amonModel: current };
    if (!task || task !== activeTask) return result;

    const previous = task.model;
    task.model = current;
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

// main CLI agent function
export async function createChatCompletionWithFallback({messages, tools, signal, now = Date.now}) {
    signal?.throwIfAborted();
    const task = activeTask;
    const prunedMessages = pruneContext(messages);
    const clients = getClients();
    const { groq, openrouter, anthropic, anthropicKey, geminiKey, deepseek, kimi, ollama } = clients;

    let lastError;
    function rememberFailure(error, provider, model) {
        if (signal?.aborted || error?.name === 'AbortError' || error?.name === 'APIUserAbortError') throw error;
        const status = error?.status ?? error?.response?.status;
        const message = String(error?.message || error || 'Unknown error');
        const prefix = status && !message.startsWith(String(status)) ? status + ' ' : '';
        lastError = clients.redact(prefix + message + ' (' + provider + ':' + model + ')');
    }

    // Attempt last successful model
    if (lastSuccessfulModel) {
        console.log(chalk.dim(`[AIClient] Trying last successful model: ${lastSuccessfulModel.provider}:${lastSuccessfulModel.model}`));
        try {
            let res;
            if (lastSuccessfulModel.provider === 'groq') res = await groq.chat.completions.create({ messages: prunedMessages, tools, model: lastSuccessfulModel.model }, { signal });
            else if (lastSuccessfulModel.provider === 'openrouter') res = await openrouter.chat.completions.create({ messages: prunedMessages, tools, model: lastSuccessfulModel.model }, { signal });
            else if (lastSuccessfulModel.provider === 'anthropic') res = await callAnthropic({ messages: prunedMessages, tools }, anthropicKey, lastSuccessfulModel.model, signal);
            else if (lastSuccessfulModel.provider === 'gemini') res = await callGemini({ messages: prunedMessages, tools }, geminiKey, lastSuccessfulModel.model, signal);
            else if (lastSuccessfulModel.provider === 'deepseek') res = await deepseek.chat.completions.create({ messages: prunedMessages, tools, model: lastSuccessfulModel.model }, { signal });
            else if (lastSuccessfulModel.provider === 'kimi') res = await kimi.chat.completions.create({ messages: prunedMessages, tools, model: lastSuccessfulModel.model }, { signal });
            else if (lastSuccessfulModel.provider === 'ollama') res = await callOllama(prunedMessages, lastSuccessfulModel.model);
            
            if (res) return answered(task, res, lastSuccessfulModel.provider, lastSuccessfulModel.model);
        } catch (e) {
            console.log(chalk.dim(`[AIClient] Cached model ${lastSuccessfulModel.provider} failed.`));
            rememberFailure(e, lastSuccessfulModel.provider, lastSuccessfulModel.model);
            lastSuccessfulModel = null;
        }
    }

    if (!groq && !openrouter && !anthropic && !geminiKey && !deepseek && !kimi && !ollama) {
        console.log(chalk.yellow('No API keys configured.'));
        return {
            choices: [{
                message: { content: 'No API keys configured. Please set them using the configuration command.' }
            }]
        };
    }

    // If the user selected a specific model, use it exclusively (no fallback)
    if (forcedModel) {
        const { provider, name } = forcedModel;
        console.log(chalk.cyan(`Using selected model: ${provider}:${name}`));
        try {
            if (provider === 'groq') {
                if (!groq) throw new Error('Groq client is not initialized.');
                const res = await groq.chat.completions.create({ messages: prunedMessages, tools, model: name }, { signal });
                recordUsage({ model: name, provider: 'groq', inputTokens: res.usage?.prompt_tokens, outputTokens: res.usage?.completion_tokens });
                return answered(task, res, 'groq', name);
            }
            if (provider === 'openrouter') {
                if (!openrouter) throw new Error('OpenRouter client is not initialized.');
                const res = await openrouter.chat.completions.create({ messages: prunedMessages, tools, model: name }, { signal });
                recordUsage({ model: name, provider: 'openrouter', inputTokens: res.usage?.prompt_tokens, outputTokens: res.usage?.completion_tokens });
                return answered(task, res, 'openrouter', name);
            }
            // Accept both 'claude' (selector prefix) and 'anthropic' (legacy)
            if (provider === 'claude' || provider === 'anthropic') {
                if (!anthropicKey) throw new Error('Anthropic API key is not configured (missing ANTHROPIC_API_KEY).');
                const res = await callAnthropic({ messages: prunedMessages, tools }, anthropicKey, name, signal);
                recordUsage({ model: name, provider: 'anthropic' });
                return answered(task, res, 'anthropic', name);
            }
            if (provider === 'gemini') {
                if (!geminiKey) throw new Error('Gemini API key is not configured.');
                const res = await callGemini({ messages: prunedMessages, tools }, geminiKey, name, signal);
                recordUsage({ model: name, provider: 'gemini' });
                return answered(task, res, 'gemini', name);
            }
            if (provider === 'deepseek') {
                if (!deepseek) throw new Error('DeepSeek client is not initialized.');
                const res = await deepseek.chat.completions.create({ messages: prunedMessages, tools, model: name }, { signal });
                recordUsage({ model: name, provider: 'deepseek', inputTokens: res.usage?.prompt_tokens, outputTokens: res.usage?.completion_tokens });
                return answered(task, res, 'deepseek', name);
            }
            if (provider === 'kimi') {
                if (!kimi) throw new Error('Kimi client is not initialized.');
                const res = await kimi.chat.completions.create({ messages: prunedMessages, tools, model: name }, { signal });
                recordUsage({ model: name, provider: 'kimi', inputTokens: res.usage?.prompt_tokens, outputTokens: res.usage?.completion_tokens });
                return answered(task, res, 'kimi', name);
            }
            // Updated Ollama for forced model
            if (provider === 'ollama') {
                const res = await callOllama(prunedMessages, name);
                recordUsage({ model: name, provider: 'ollama' });
                return answered(task, res, 'ollama', name);
            }
            throw new Error(`Provider "${provider}" is not recognized.`);
        } catch (error) {
            // Clear the forced model so subsequent messages fall back to the automatic chain
            rememberFailure(error, provider, name);
            console.log(chalk.yellow('Selected model failed: ' + lastError + '. Clearing selection and falling back to auto chain...'));
            forcedModel = null;
            // Fall through to the automatic fallback chain below
        }
    }


    // Tier 1: Groq
    if (groq) {
        for (const model of model_list) {
            if (isCoolingDown(model, now())) continue;
            try {
                const res = await groq.chat.completions.create({ messages: prunedMessages, tools, model }, { signal });
                recordUsage({ model, provider: 'groq', inputTokens: res.usage?.prompt_tokens, outputTokens: res.usage?.completion_tokens });
                return answered(task, res, 'groq', model);
            } catch (error) {
                rememberFailure(error, 'groq', model);
                markModelFailed(model, now());
                console.log(chalk.yellow(`Groq Model ${model} failed, trying next model`));
            }
        }
    }

    // Tier 2: OpenRouter
    console.log(chalk.magenta('Groq exhausted or not configured — trying OpenRouter...'));
    if (openrouter) {
        for (const openRouterModel of openrouter_model_list) {
            if (isCoolingDown(openRouterModel, now())) continue;
            try {
                const res = await openrouter.chat.completions.create({ messages: prunedMessages, tools, model: openRouterModel }, { signal });
                recordUsage({ model: openRouterModel, provider: 'openrouter', inputTokens: res.usage?.prompt_tokens, outputTokens: res.usage?.completion_tokens });
                return answered(task, res, 'openrouter', openRouterModel);
            } catch (error) {
                rememberFailure(error, 'openrouter', openRouterModel);
                markModelFailed(openRouterModel, now());
                console.log(chalk.yellow(`OpenRouter Model ${openRouterModel} failed, trying next model`));
            }
        }
    }

    // Tier 3: Claude / Anthropic
    if (anthropic && anthropicKey) {
        console.log(chalk.magenta('Groq + OpenRouter exhausted — trying Claude...'));
        for (const model of claude_model_list) {
            if (isCoolingDown(model, now())) continue;
            try {
                const res = await callAnthropic({ messages: prunedMessages, tools }, anthropicKey, model, signal);
                recordUsage({ model, provider: 'anthropic' });
                return answered(task, res, 'anthropic', model);
            } catch (error) {
                rememberFailure(error, 'anthropic', model);
                markModelFailed(model, now());
                console.log(chalk.yellow(`Claude Model ${model} failed, trying next model`));
            }
        }
    }

    // Tier 4: Gemini
    if (geminiKey) {
        console.log(chalk.magenta('Groq + OpenRouter + Claude exhausted — trying Gemini...'));
        for (const modelName of gemini_model_list) {
            if (isCoolingDown(modelName, now())) continue;
            try {
                const res = await callGemini({ messages: prunedMessages, tools }, geminiKey, modelName, signal);
                recordUsage({ model: modelName, provider: 'gemini' });
                return answered(task, res, 'gemini', modelName);
            } catch (error) {
                rememberFailure(error, 'gemini', modelName);
                markModelFailed(modelName, now());
                console.log(chalk.yellow(`Gemini model ${modelName} failed, trying next model`));
            }
        }
    }

    // Tier 5: DeepSeek
    if (deepseek) {
        console.log(chalk.magenta('Groq + OpenRouter + Claude + Gemini exhausted — trying DeepSeek...'));
        for (const model of deepseek_model_list) {
            if (isCoolingDown(model, now())) continue;
            try {
                const res = await deepseek.chat.completions.create({ messages: prunedMessages, tools, model }, { signal });
                recordUsage({ model, provider: 'deepseek', inputTokens: res.usage?.prompt_tokens, outputTokens: res.usage?.completion_tokens });
                return answered(task, res, 'deepseek', model);
            } catch (error) {
                rememberFailure(error, 'deepseek', model);
                markModelFailed(model, now());
                console.log(chalk.yellow(`DeepSeek Model ${model} failed, trying next model`));
            }
        }
    }

    // Tier 6: Kimi
    if (kimi) {
        console.log(chalk.magenta('Groq + OpenRouter + Claude + Gemini + DeepSeek exhausted — trying Kimi...'));
        for (const model of kimi_model_list) {
            if (isCoolingDown(model, now())) continue;
            try {
                const res = await kimi.chat.completions.create({ messages: prunedMessages, tools, model }, { signal });
                recordUsage({ model, provider: 'kimi', inputTokens: res.usage?.prompt_tokens, outputTokens: res.usage?.completion_tokens });
                return answered(task, res, 'kimi', model);
            } catch (error) {
                rememberFailure(error, 'kimi', model);
                markModelFailed(model, now());
                console.log(chalk.yellow(`Kimi Model ${model} failed, trying next model`));
            }
        }
    }

    // Tier 7: Ollama (DISABLED BY POLICY - KEPT FOR COMPLIANCE)
    
    // console.log(chalk.magenta('Groq + OpenRouter + Claude + Gemini + DeepSeek + Kimi exhausted — trying local Ollama...'));
    // if (ollama) {
    //     const ollamaModel = getConfig().ollamaModel || 'qwen2.5-coder:3b';
    //     try {
    //         const res = await callOllama(prunedMessages, ollamaModel, tools);
    //         recordUsage({ model: ollamaModel, provider: 'ollama' });
    //         return res;
    //     } catch (error) {
    //         lastError = error;
    //         console.log(chalk.yellow(`Ollama Model ${ollamaModel} failed: ${error.message}`));
    //     }
    // }
    throw new AllModelsFailedError(lastError);
}
