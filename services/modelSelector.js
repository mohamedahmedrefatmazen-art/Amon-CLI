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
