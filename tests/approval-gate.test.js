import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { once } from 'node:events';
import { test, mock } from 'node:test';
import inquirer from 'inquirer';
import { requestApproval, setApprovalHandler, resetTaskApproval, acceptAllFileApprovals } from '../services/approvalGate.js';

test('pre-aborted approval skips the prompt', async t => {
  const module = t.mock.method(inquirer, 'createPromptModule', () => assert.fail());
  const prompt = t.mock.method(inquirer, 'prompt', () => assert.fail());
  assert.equal(await requestApproval('Example', { signal: AbortSignal.abort() }), false);
  assert.equal(module.mock.callCount() + prompt.mock.callCount(), 0);
});

test('abort closes an open fallback prompt', { timeout: 2000 }, async t => {
  const controller = new AbortController();
  const input = new PassThrough();
  const output = new PassThrough();
  t.after(() => {
    controller.abort();
    input.destroy();
    output.destroy();
  });
  const create = inquirer.createPromptModule;
  t.mock.method(inquirer, 'createPromptModule', options => create({ ...options, input, output }));
  const opened = once(output, 'data');
  const result = requestApproval('Example', { signal: controller.signal });
  await opened;
  assert.equal(input.isPaused(), false);
  controller.abort();
  assert.equal(await result, false);
  assert.equal(input.isPaused(), true);
});

test('abort refuses a pending Ink approval', { timeout: 2000 }, async t => {
  const controller = new AbortController();
  t.after(() => setApprovalHandler(null));
  setApprovalHandler((description, { signal }) => {
    assert.equal(signal, controller.signal);
    return new Promise(() => {});
  });
  const result = requestApproval('Example', { signal: controller.signal });
  controller.abort();
  assert.equal(await result, false);
});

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

test('accept all applies only to file diffs and resets for the next task', async t => {
  t.after(() => { setApprovalHandler(null); resetTaskApproval(); });
  let prompted = 0;
  setApprovalHandler(async () => { prompted++; return true; });
  const diff = [{ type: 'add', text: 'new line' }];
  resetTaskApproval();
  assert.equal(await requestApproval('Edit first.js', { diff }), true);
  acceptAllFileApprovals();
  assert.equal(await requestApproval('Edit second.js', { diff }), true);
  assert.equal(await requestApproval('Run tests'), true);
  assert.equal(prompted, 2);
  resetTaskApproval();
  assert.equal(await requestApproval('Edit next run.js', { diff }), true);
  assert.equal(prompted, 3);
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
    'services/modelSelector': ['getAvailableModels', 'resolveSavedModel', 'modelLabel', 'modelPickerEmptyMessage'],
    'services/config-service': ['setConfig', 'getConfig', 'deleteConfig'],
    'services/usageTracker': ['getStats'],
    'services/clearHistory': ['clearHistory'],
    'services/Skip-service': ['requestSkip'],
    'services/ai': ['abortAgent'],
    'services/aiClient': ['setForcedModel', 'getLastModel'],
    'kernel/engine': ['AmonKernel'],
    'services/renderMarkdown': ['renderMarkdown'],
  })) {
    mock.module(`../${module}.js`, { exports: Object.fromEntries(names.map(name => [name, null])) });
  }
  const { canSubmit } = await import('../ink-main.js');
  assert.equal(canSubmit(false, null), true);
  assert.equal(canSubmit(true, null), false);
  assert.equal(canSubmit(false, {}), false);
  assert.equal(canSubmit(true, {}), false);
});
