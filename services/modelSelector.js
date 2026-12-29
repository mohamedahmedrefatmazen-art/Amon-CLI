import { getConfig } from './config-service.js';
import { model_list, openrouter_model_list, claude_model_list, gemini_model_list, deepseek_model_list, kimi_model_list } from './aiClient.js';
import chalk from 'chalk';

export function getAvailableModels() {
    const config = getConfig();
    const available = {};

    if (config.groqApiKey || process.env.GROQ_API_KEY) available.groq = model_list;
    if (config.openRouterApiKey || process.env.OPENROUTER_API_KEY) available.openrouter = openrouter_model_list;
    if (config.anthropicApiKey || process.env.ANTHROPIC_API_KEY) available.claude = claude_model_list;
    if (config.geminiApiKey || process.env.GEMINI_API_KEY) available.gemini = gemini_model_list;
    if (config.deepSeekApiKey || process.env.DEEPSEEK_API_KEY) available.deepseek = deepseek_model_list;
    if (config.kimiApiKey || process.env.KIMI_API_KEY) available.kimi = kimi_model_list;
    available.ollama = [config.ollamaModel || 'qwen2.5-coder:7b-instruct'];

    return available;
}

// Decide what to do with the model saved by /model in an earlier session.
// Values without "provider:" (such as the schema default) mean no choice was made.
export function resolveSavedModel(saved, available) {
    if (typeof saved !== 'string' || !saved.includes(':')) return { model: null, notice: null };
    const [provider, ...rest] = saved.split(':');
    const name = rest.join(':');
    if (available[provider]?.includes(name)) return { model: { provider, name, id: saved }, notice: null };
    return {
        model: null,
        notice: `Saved model ${saved} is no longer available; using automatic selection.`,
    };
}

// Text for the status line: the model that really answered last, otherwise the
// user's selection, otherwise automatic selection.
export function modelLabel(lastModel, selected) {
    if (lastModel) return lastModel;
    if (selected) return `${selected} (selected)`;
    return 'auto';
}
