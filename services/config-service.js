import Conf from 'conf';

const schema = {
    legacyKernelCalls: { type: 'boolean', default: false },
    disabledProviders: { type: 'array', items: { type: 'string' }, default: [] },
    primaryProvider: {
        type: 'string',
        enum: ['groq', 'openrouter', 'anthropic', 'gemini', 'deepseek', 'kimi', 'ollama'],
        default: 'gemini'
    },
    groqApiKey: {
        type: 'string'
    },
    openRouterApiKey: {
        type: 'string'
    },
    anthropicApiKey: {
        type: 'string'
    },
    geminiApiKey: {
        type: 'string'
    },
    deepSeekApiKey: {
        type: 'string'
    },
    kimiApiKey: {
        type: 'string'
    },
    ollamaUrl: {
        type: 'string',
        default: 'http://127.0.0.1:11434/v1'
    },
    ollamaModel: {
        type: 'string',
        //qwen2.5-coder:7b-instruct
        default: 'qwen2.5-coder:7b-instruct'
    },
    githubMcpToken: {
        type: 'string'
    },
    figmaAccessToken: {
        type: 'string'
    },
    selectedModel: {
        type: 'string',
        default: 'gemini-3.1-flash-lite'
    },
    keysSavedAt: { type: 'number' },
};

const config = new Conf({ projectName: 'cluade-agent', schema });

export const getConfig = () => config.store;
export const setConfig = (newConfig) => config.set(newConfig);
export const clearConfig = () => config.clear();
export const deleteConfig = (key) => config.delete(key);
