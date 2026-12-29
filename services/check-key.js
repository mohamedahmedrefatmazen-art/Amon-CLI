import { getConfig, setConfig } from "./config-service.js";
import { getDisabledProviders, rl } from "./aiClient.js";
import chalk from "chalk";
import boxen from "boxen";

const askQuestion = query => new Promise(resolve => rl.question(query, resolve));

export async function checkAndWarnAboutMissingKeys({ ask = askQuestion } = {}) {
    const config = getConfig();
    const disabled = getDisabledProviders(config);
    const providers = [
        ['groq', config.groqApiKey || process.env.GROQ_API_KEY],
        ['openrouter', config.openRouterApiKey || process.env.OPENROUTER_API_KEY],
        ['anthropic', config.anthropicApiKey || process.env.ANTHROPIC_API_KEY],
        ['gemini', config.geminiApiKey || process.env.GEMINI_API_KEY],
        ['deepseek', config.deepSeekApiKey || process.env.DEEPSEEK_API_KEY],
        ['kimi', config.kimiApiKey || process.env.KIMI_API_KEY],
    ];

    const githubToken = config.githubMcpToken || process.env.GITHUB_MCP_TOKEN;
    const figmaToken = config.figmaAccessToken || process.env.FIGMA_ACCESS_TOKEN;
    if (!providers.some(([, key]) => key) && !githubToken && !figmaToken) {
        console.log(boxen(
            chalk.yellow.bold('Configuration Missing!') + '\n\n' +
            chalk.white('No API keys detected. Please provide at least one key to continue.'),
            { padding: 1, margin: 1, borderStyle: 'round', borderColor: 'yellow' }
        ));

        const newGroqKey = await ask(chalk.cyan('Enter your Groq API Key (or press Enter to skip): '));
        const newOpenRouterKey = await ask(chalk.cyan('Enter your OpenRouter API Key (or press Enter to skip): '));
        const newAnthropicKey = await ask(chalk.cyan('Enter your Anthropic API Key (or press Enter to skip): '));
        const newGeminiKey = await ask(chalk.cyan('Enter your Gemini API Key (or press Enter to skip): '));
        const newGithubToken = await ask(chalk.cyan('Enter your GitHub MCP Token (or press Enter to skip): '));
        const newFigmaToken = await ask(chalk.cyan('Enter your Figma Access Token (or press Enter to skip): '));
        const newDeepSeekKey = await ask(chalk.cyan('Enter your DeepSeek API Key (or press Enter to skip): '));
        const newKimiKey = await ask(chalk.cyan('Enter your Kimi API Key (or press Enter to skip): '));
        const newOllamaUrl = await ask(chalk.cyan('Enter your Ollama URL (default: http://localhost:11434/v1, or press Enter): '));
        const newOllamaModel = await ask(chalk.cyan('Enter your Ollama model name (default: llama3.2, or press Enter): '));

        if (!newGroqKey.trim() && !newOpenRouterKey.trim() && !newAnthropicKey.trim() && !newGeminiKey.trim() && !newGithubToken.trim() && !newFigmaToken.trim() && !newDeepSeekKey.trim() && !newKimiKey.trim() && !newOllamaUrl.trim() && !newOllamaModel.trim()) {
            console.log(chalk.red('No keys or local settings provided. Exiting.'));
            process.exit(1);
        }

        const newConfig = {};
        if (newGroqKey.trim()) newConfig.groqApiKey = newGroqKey.trim();
        if (newOpenRouterKey.trim()) newConfig.openRouterApiKey = newOpenRouterKey.trim();
        if (newAnthropicKey.trim()) newConfig.anthropicApiKey = newAnthropicKey.trim();
        if (newGeminiKey.trim()) newConfig.geminiApiKey = newGeminiKey.trim();
        if (newGithubToken.trim()) newConfig.githubMcpToken = newGithubToken.trim();
        if (newFigmaToken.trim()) newConfig.figmaAccessToken = newFigmaToken.trim();
        if (newDeepSeekKey.trim()) newConfig.deepSeekApiKey = newDeepSeekKey.trim();
        if (newKimiKey.trim()) newConfig.kimiApiKey = newKimiKey.trim();
        if (newOllamaUrl.trim()) newConfig.ollamaUrl = newOllamaUrl.trim();
        if (newOllamaModel.trim()) newConfig.ollamaModel = newOllamaModel.trim();
        setConfig(newConfig);
        console.log(chalk.green('Configuration saved!'));
        return;
    }

    for (const [provider, key] of providers) {
        if (!key && !disabled.has(provider)) {
            console.log(chalk.yellow(`${provider} key missing; add it with amon key setup.`));
        }
    }
}
