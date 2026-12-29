import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

let config = {};
let anthropicCalls = 0;
let savedConfig;
mock.module('../services/config-service.js', { exports: {
    getConfig: () => config,
    setConfig: value => { savedConfig = value; },
} });
mock.module('../services/usageTracker.js', { exports: { recordUsage() {} } });
mock.module('../services/anthropicAdapter.js', { exports: { callAnthropic: async () => {
    anthropicCalls++;
    return { choices: [{ message: { content: 'ok' } }] };
} } });
mock.module('../services/geminiAdapter.js', { exports: { callGemini: async () => ({ choices: [{ message: { content: 'ok' } }] }) } });
mock.module('groq-sdk', { exports: { default: class { constructor() {} } } });
mock.module('openai', { exports: { default: class { constructor() {} } } });

const ai = await import('../services/aiClient.js');
const { checkAndWarnAboutMissingKeys } = await import('../services/check-key.js');
const providerEnv = ['GROQ_API_KEY', 'OPENROUTER_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'DEEPSEEK_API_KEY', 'KIMI_API_KEY', 'GITHUB_MCP_TOKEN', 'FIGMA_ACCESS_TOKEN'];
const originalProviderEnv = Object.fromEntries(providerEnv.map(key => [key, process.env[key]]));
for (const key of providerEnv) delete process.env[key];

test('loads install .env when cwd is a project folder and ignores project .env', async t => {
    const originalCwd = process.cwd();
    const keys = ['GROQ_API_KEY', 'OPENROUTER_API_KEY'];
    const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'amon-key-loading-'));
    const install = path.join(root, 'install');
    const project = path.join(root, 'project');
    await fs.mkdir(path.join(install, 'services'), { recursive: true });
    await fs.mkdir(project);
    await fs.writeFile(path.join(install, '.env'), 'GROQ_API_KEY=test-key\n');
    await fs.writeFile(path.join(project, '.env'), 'OPENROUTER_API_KEY=project-key\n');
    t.after(async () => {
        process.chdir(originalCwd);
        for (const key of keys) {
            if (previous[key] === undefined) delete process.env[key];
            else process.env[key] = previous[key];
        }
        await fs.rm(root, { recursive: true, force: true });
    });
    for (const key of keys) delete process.env[key];
    process.chdir(project);
    ai.loadAmonEnvironment(pathToFileURL(path.join(install, 'services', 'aiClient.js')).href);
    assert.equal(process.env.GROQ_API_KEY, 'test-key');
    assert.equal(process.env.OPENROUTER_API_KEY, undefined);
});

test('disabled provider is skipped in fallback chain', async () => {
    config = { anthropicApiKey: 'test-key', disabledProviders: ['claude'] };
    const previousDisabled = process.env.AMON_DISABLED_PROVIDERS;
    delete process.env.AMON_DISABLED_PROVIDERS;
    anthropicCalls = 0;
    const response = await ai.createChatCompletionWithFallback({ messages: [] });
    assert.equal(response.choices[0].message.content, 'No API keys configured. Please set them using the configuration command.');
    assert.equal(anthropicCalls, 0);
    assert.deepEqual([...ai.getDisabledProviders(config)], ['anthropic']);
    process.env.AMON_DISABLED_PROVIDERS = 'claude';
    assert.ok(ai.getDisabledProviders({}).has('anthropic'));
    if (previousDisabled === undefined) delete process.env.AMON_DISABLED_PROVIDERS;
    else process.env.AMON_DISABLED_PROVIDERS = previousDisabled;
});

test('startup reports each enabled provider with no key once', async t => {
    config = { groqApiKey: 'test-key', disabledProviders: ['claude'] };
    const previousDisabled = process.env.AMON_DISABLED_PROVIDERS;
    delete process.env.AMON_DISABLED_PROVIDERS;
    const lines = [];
    const originalLog = console.log;
    console.log = line => lines.push(String(line).replace(/\u001b\[[0-9;]*m/g, ''));
    t.after(() => {
        console.log = originalLog;
        if (previousDisabled === undefined) delete process.env.AMON_DISABLED_PROVIDERS;
        else process.env.AMON_DISABLED_PROVIDERS = previousDisabled;
    });
    await checkAndWarnAboutMissingKeys();
    assert.equal(lines.length, 4);
    assert.ok(lines.every(line => line.includes('key missing')));
    assert.ok(lines.every(line => !line.includes('anthropic')));
});

test('first-run key setup asks for settings and saves entered keys', async t => {
    config = {};
    savedConfig = undefined;
    const prompts = [];
    const ask = async prompt => {
        prompts.push(prompt);
        return prompts.length === 1 ? 'test-key' : '';
    };
    let exitCode;
    t.mock.method(process, 'exit', code => { exitCode = code; });
    await checkAndWarnAboutMissingKeys({ ask });
    assert.equal(prompts.length, 10);
    assert.equal(savedConfig.groqApiKey, 'test-key');
    assert.equal(exitCode, undefined);
});

test('first-run key setup exits when every prompt is skipped', async t => {
    config = {};
    const prompts = [];
    const ask = async prompt => {
        prompts.push(prompt);
        return '';
    };
    let exitCode;
    t.mock.method(process, 'exit', code => { exitCode = code; });
    await checkAndWarnAboutMissingKeys({ ask });
    assert.equal(prompts.length, 10);
    assert.equal(exitCode, 1);
});

test.after(() => {
    ai.rl.close();
    for (const key of providerEnv) {
        if (originalProviderEnv[key] === undefined) delete process.env[key];
        else process.env[key] = originalProviderEnv[key];
    }
});
