import { getConfig } from "./config-service.js";
import { getDisabledProviders } from "./aiClient.js";
import chalk from "chalk";
export async function checkAndWarnAboutMissingKeys() {
    const config = getConfig();
    const disabled = getDisabledProviders(config);
    const providers = [
        ['groq', config.groqApiKey || process.env.GROQ_API_KEY],
        ['openrouter', config.openRouterApiKey || process.env.OPENROUTER_API_KEY],
        ['claude', config.anthropicApiKey || process.env.ANTHROPIC_API_KEY],
        ['gemini', config.geminiApiKey || process.env.GEMINI_API_KEY],
        ['deepseek', config.deepSeekApiKey || process.env.DEEPSEEK_API_KEY],
        ['kimi', config.kimiApiKey || process.env.KIMI_API_KEY],
    ];
    for (const [provider, key] of providers) {
        if (!key && !disabled.has(provider === 'claude' ? 'anthropic' : provider)) {
            console.log(chalk.yellow(`${provider} key missing; add it with amon key setup.`));
        }
    }
}
