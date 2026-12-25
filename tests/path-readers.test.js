import { createMockProvider, toolCallReply } from './helpers/mockProvider.js';
import { after, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { makeTempDir, removeTempDir } from './helpers/tmp.js';

delete process.env.GITHUB_MCP_TOKEN;
const cwd = process.cwd();
const dir = makeTempDir();
process.chdir(dir);
after(() => {
    process.chdir(cwd);
    removeTempDir(dir);
});

mock.module('../services/approvalGate.js', { namedExports: { requestApproval: async () => false } });

const provider = createMockProvider([toolCallReply('extract_user_stories', {
    stories: [{ title: 'Login', description: 'Sign in' }],
})]);
mock.module('../services/aiClient.js', { namedExports: { createChatCompletionWithFallback: provider } });
const { extractStoriesFromFile, loadPRDFromArgs } = await import('../services/PRD-service.js');
const { buildMessageWithFileContext } = await import('../services/extractFiles.js');
await fs.writeFile('inside.txt', 'Allow sign in');

test('PRD traversal is rejected before reading or calling the model', async t => {
    const read = t.mock.method(fs, 'readFile', async () => '');
    assert.match(await extractStoriesFromFile({ filePath: '../outside.txt' }), /^Error: .*outside the project/);
    assert.equal(read.mock.callCount(), 0);
    assert.equal(provider.calls.length, 0);
});

test('outside mention is replaced with a note without reading it', async t => {
    const read = t.mock.method(fs, 'readFile', async () => '');
    assert.match(await buildMessageWithFileContext('@../outside.txt'), /outside the project/);
    assert.equal(read.mock.callCount(), 0);
});

test('local file reaches the PRD model and mention context', async () => {
    assert.match(await extractStoriesFromFile({ filePath: 'inside.txt' }), /Login/);
    assert.match(provider.calls[0].messages[0].content, /Allow sign in/);
    assert.match(await buildMessageWithFileContext('@inside.txt'), /Allow sign in/);
});

test('--prd reads a local file', async t => {
    const argv = process.argv;
    t.after(() => { process.argv = argv; });
    process.argv = [...argv, '--prd', 'inside.txt'];
    assert.equal(await loadPRDFromArgs(), 'Allow sign in');
});
