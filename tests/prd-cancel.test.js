import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockProvider } from './helpers/mockProvider.js';

delete process.env.GITHUB_MCP_TOKEN;
const started = Promise.withResolvers();
const pending = Promise.withResolvers();
const provider = createMockProvider([pending.promise]);
mock.module('../services/aiClient.js', {
    namedExports: {
        createChatCompletionWithFallback(options) {
            options.signal?.addEventListener('abort', () => pending.reject(options.signal.reason), { once: true });
            started.resolve();
            return provider(options);
        },
    },
});
mock.module('../services/file-executer.js', {
    namedExports: { resolveInsideProject: resolved => ({ resolved }) },
});
mock.module('../helper/readRequirementsFile.js', {
    namedExports: { readRequirementsFile: () => 'Add a search box.' },
});
const { extractStoriesFromFile } = await import('../services/PRD-service.js');
const args = { filePath: 'prd.md' };

test('already cancelled extraction skips the provider', async () => {
    await assert.rejects(extractStoriesFromFile(args, { signal: AbortSignal.abort() }), { name: 'AbortError' });
    assert.equal(provider.calls.length, 0);
});

test('cancelling active extraction aborts the provider without retry', { timeout: 1000 }, async () => {
    const controller = new AbortController();
    const result = extractStoriesFromFile(args, { signal: controller.signal });
    await started.promise;
    assert.equal(provider.calls[0].signal, controller.signal);
    controller.abort();
    await assert.rejects(result, { name: 'AbortError' });
    assert.equal(provider.calls.length, 1);
});
