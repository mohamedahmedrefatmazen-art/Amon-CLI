import { createMockProvider, textReply } from './helpers/mockProvider.js';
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

let provider;
mock.module('../services/aiClient.js', {
    namedExports: { createChatCompletionWithFallback: args => provider(args) },
});
mock.module('../helper/brain.js', { namedExports: { getComponent: async () => null } });
const { applyDgaStandard } = await import('../services/dgaApply.js');
const original = '<button>Save</button>';
await fs.mkdir('dga-standard');
await fs.writeFile('dga-standard/DGA-GUIDE.md', 'Button guide');
await fs.writeFile('dga-standard/dga-tokens.css', '');
await fs.writeFile('index.html', original);

test('DGA reports a refused write and leaves the HTML unchanged', async () => {
    provider = createMockProvider([textReply(JSON.stringify({
        needsChanges: true, fixedMarkup: '<button class="primary">Save</button>',
    }))]);
    const result = await applyDgaStandard();
    assert.match(result, /^Action refused by user/);
    assert.doesNotMatch(result, /Applied|No changes needed/);
    assert.equal(await fs.readFile('index.html', 'utf8'), original);
});

test('DGA returns the model failure cause without claiming compliance', async () => {
    provider = createMockProvider([]);
    const result = await applyDgaStandard();
    assert.match(result, /^Error: .*Mock provider response queue exhausted/);
    assert.doesNotMatch(result, /Applied|No changes needed/);
});

const write = mock.fn(async () => 'Cancelled by user.');
mock.module('../services/file-executer.js', {
    namedExports: {
        readFile: async () => original.repeat(2),
        readFolder: async () => ['first.html', 'second.html'],
        writeFileContentToDisk: write,
        listFiles: async () => [],
        getCurrentProjectPath: () => dir,
    },
});
const { applyDgaStandard: applyWithMockFiles } = await import('../services/dgaApply.js?cancel');
const fix = textReply(JSON.stringify({ needsChanges: true, fixedMarkup: '<button>Fixed</button>' }));

test('aborting during analysis skips remaining elements, approvals and writes', async () => {
    const controller = new AbortController();
    const model = createMockProvider([fix]);
    provider = async args => {
        const reply = await model(args);
        controller.abort();
        return reply;
    };
    assert.equal(await applyWithMockFiles({ signal: controller.signal }), 'Cancelled by user.');
    assert.equal(model.calls.length, 1);
    assert.equal(model.calls[0].signal, controller.signal);
    assert.equal(write.mock.callCount(), 0);
});

test('a cancelled write stops DGA before the next file', async () => {
    const { signal } = new AbortController();
    provider = createMockProvider([fix, fix]);
    assert.equal(await applyWithMockFiles({ signal }), 'Cancelled by user.');
    assert.equal(provider.calls.length, 2);
    assert.equal(write.mock.callCount(), 1);
    assert.equal(write.mock.calls[0].arguments[1].signal, signal);
});
