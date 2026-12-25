import assert from 'node:assert/strict';
import { test, mock } from 'node:test';
import inquirer from 'inquirer';
import { requestApproval, setApprovalHandler } from '../services/approvalGate.js';

test('approval delegates both decisions without opening inquirer', async t => {
  const prompt = t.mock.method(inquirer, 'prompt', () => assert.fail('Unexpected prompt'));
  t.after(() => setApprovalHandler(null));
  for (const decision of [true, false]) {
    const handler = t.mock.fn(async () => decision);
    setApprovalHandler(handler);
    assert.equal(await requestApproval('Write example.txt (3 bytes)'), decision);
    assert.deepEqual(handler.mock.calls[0].arguments, ['Write example.txt (3 bytes)']);
  }
  assert.equal(prompt.mock.callCount(), 0);
});

test('clearing the handler restores plain CLI approval', async t => {
  setApprovalHandler(null);
  const prompt = t.mock.method(inquirer, 'prompt', async () => ({ decision: 'Accept' }));
  assert.equal(await requestApproval('Example'), true);
  assert.equal(prompt.mock.callCount(), 1);
});

test('Ink blocks chat submission during a turn or pending approval', async () => {
  // Isolate the UI guard from project configuration, tools and model clients.
  for (const [module, names] of Object.entries({
    'config': ['PROJECT_ROOT'],
    'services/extractFiles': ['buildMessageWithFileContext'],
    'ai/prompts': ['getBlueprintPrompt'],
    'services/file-executer': ['getCurrentProjectPath', 'saveSession'],
    'services/clearToken': ['handleClearCommand'],
    'services/modelSelector': ['getAvailableModels'],
    'services/config-service': ['setConfig', 'getConfig'],
    'services/usageTracker': ['getStats'],
    'services/clearHistory': ['clearHistory'],
    'services/Skip-service': ['requestSkip'],
    'services/ai': ['abortAgent'],
    'services/aiClient': ['setForcedModel'],
    'kernel/engine': ['AmonKernel'],
  })) {
    mock.module(`../${module}.js`, { exports: Object.fromEntries(names.map(name => [name, null])) });
  }
  const { canSubmit } = await import('../ink-main.js');
  assert.equal(canSubmit(false, null), true);
  assert.equal(canSubmit(true, null), false);
  assert.equal(canSubmit(false, {}), false);
  assert.equal(canSubmit(true, {}), false);
});
