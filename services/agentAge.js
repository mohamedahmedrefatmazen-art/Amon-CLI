import chalk from "chalk";
import { getConfig, setConfig } from "./config-service.js";

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export function checkKeyExpiry() {
    const config = getConfig();
    if (config.keysSavedAt && (Date.now() - config.keysSavedAt) > THIRTY_DAYS_MS) {
        console.log(chalk.yellow('Stored API keys are over 30 days old — clearing for security. You will be asked to re-enter them.'));
        config.clear ? config.clear() : setConfig({ groqApiKey: undefined, openRouterApiKey: undefined, anthropicApiKey: undefined, githubMcpToken: undefined, figmaAccessToken: undefined, keysSavedAt: undefined });
    }
}