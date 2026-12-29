import { getConfig } from './config-service.js';
import { model_list, openrouter_model_list, claude_model_list, gemini_model_list, deepseek_model_list, kimi_model_list, getDisabledProviders, isModelUsable } from './aiClient.js';
import chalk from 'chalk';

export function getAvailableModels() {
    const config = getConfig();
    const available = {};
    const disabled = getDisabledProviders(config);

    const providers = [
        ['groq', config.groqApiKey || process.env.GROQ_API_KEY, model_list],
        ['openrouter', config.openRouterApiKey || process.env.OPENROUTER_API_KEY, openrouter_model_list],
        ['claude', config.anthropicApiKey || process.env.ANTHROPIC_API_KEY, claude_model_list],
        ['gemini', config.geminiApiKey || process.env.GEMINI_API_KEY, gemini_model_list],
        ['deepseek', config.deepSeekApiKey || process.env.DEEPSEEK_API_KEY, deepseek_model_list],
        ['kimi', config.kimiApiKey || process.env.KIMI_API_KEY, kimi_model_list],
    ];
    for (const [provider, key, models] of providers) {
        if (key && !disabled.has(provider === 'claude' ? 'anthropic' : provider)) {
            const usable = models.filter(model => isModelUsable(provider, model));
            if (usable.length) available[provider] = usable;
        }
    }

    return available;
}

export function modelPickerEmptyMessage(available) {
    return Object.values(available).some(models => models.length > 0)
        ? null
        : 'No models available. Add a key with amon key setup.';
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
