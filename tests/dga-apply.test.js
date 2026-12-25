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
