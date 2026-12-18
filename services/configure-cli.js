import inquirer from 'inquirer';
import { setConfig } from './config-service.js';

export async function runConfigurationFlow() {
    const answers = await inquirer.prompt([
        {
            type: 'select',
            name: 'primaryProvider',
            message: 'Select your primary AI provider:',
            choices: [
                { name: 'Gemini', value: 'gemini' },
                { name: 'Groq', value: 'groq' },
                { name: 'OpenRouter', value: 'openrouter' },
                { name: 'Anthropic', value: 'anthropic' },
                { name: 'DeepSeek', value: 'deepseek' },
                { name: 'Kimi', value: 'kimi' },
                { name: 'Ollama (Local)', value: 'ollama' }
            ]
        },
        {
            type: 'input',
            name: 'ollamaUrl',
            message: 'Enter your Ollama URL (default: http://localhost:11434/v1):',
            default: 'http://127.0.0.1:11434/v1'
        },
        {
            type: 'input',
            name: 'ollamaModel',
            message: 'Enter your Ollama model name (default: qwen2.5-coder:7b-instruct):',
            default: 'qwen2.5-coder:7b-instruct'
        },
        {
            type: 'password',
            name: 'groqApiKey',
            message: 'Enter your Groq API Key (leave empty if not using Groq):',
            mask: '*'
        },
        {
            type: 'password',
            name: 'openRouterApiKey',
            message: 'Enter your OpenRouter API Key (leave empty if not using OpenRouter):',
            mask: '*'
        },
        {
            type: 'password',
            name: 'anthropicApiKey',
            message: 'Enter your Anthropic API Key (leave empty if not using Anthropic):',
            mask: '*'
        },
        {
            type: 'password',
            name: 'geminiApiKey',
            message: 'Enter your Gemini API Key (leave empty if not using Gemini):',
            mask: '*'
        },
        {
            type: 'password',
            name: 'deepSeekApiKey',
            message: 'Enter your DeepSeek API Key (leave empty if not using DeepSeek):',
            mask: '*'
        },
        {
            type: 'password',
            name: 'kimiApiKey',
            message: 'Enter your Kimi API Key (leave empty if not using Kimi):',
            mask: '*'
        },
        {
            type: 'password',
            name: 'githubMcpToken',
            message: 'Enter your GitHub MCP Token (leave empty if not using GitHub MCP):',
            mask: '*'
        },
        {
            type: 'password',
            name: 'figmaAccessToken',
            message: 'Enter your Figma Access Token (leave empty if not using Figma):',
            mask: '*'
        }
    ]);

    setConfig({ ...answers, keysSavedAt: Date.now() });
    console.log('Configuration saved successfully!');
}
