import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { fileURLToPath } from 'node:url';

// Keep real mention expansion, but isolate the UI from project state and providers.
mock.module('../services/file-executer.js', { exports: {
  getCurrentProjectPath: null,
  saveSession: null,
  resolveInsideProject: () => ({ resolved: fileURLToPath(import.meta.url) }),
} });
for (const [module, names] of Object.entries({
  config: ['PROJECT_ROOT'],
  'services/approvalGate': ['setApprovalHandler', 'acceptAllFileApprovals'],
  'services/clearToken': ['handleClearCommand'],
  'services/modelSelector': ['getAvailableModels', 'resolveSavedModel', 'modelLabel', 'modelPickerEmptyMessage'],
  'services/config-service': ['setConfig', 'getConfig', 'deleteConfig'],
  'services/usageTracker': ['getStats'],
  'services/clearHistory': ['clearHistory'],
  'services/ai': ['getAbortSignal'],
  'services/aiClient': ['setForcedModel', 'getLastModel'],
  'services/renderMarkdown': ['renderMarkdown'],
  'kernel/engine': ['AmonKernel'],
})) {
  mock.module(`../${module}.js`, { exports: Object.fromEntries(names.map(name => [name, null])) });
}
const { runTurn, isExitCommand } = await import('../ink-main.js');

test('Ink sends the first request unchanged and expands file mentions on subsequent turns', async () => {
  const kernel = { messages: [], run: mock.fn() };
  const text = 'Create an empty folder named photos';
  const signal = new AbortController().signal;
  await runTurn(kernel, text, signal);
  assert.deepEqual(kernel.run.mock.calls[0].arguments, [text, { signal }]);
  await runTurn(kernel, 'Review @ink-input.test.js', signal);
  assert.match(kernel.run.mock.calls[1].arguments[0], /^Review \n--- FILE: ink-input\.test\.js ---\nimport assert/);
});

test('only standalone exit and quit commands close Ink', () => {
  for (const command of ['exit', ' EXIT ', 'quit', '\tQuIt\n']) {
    assert.equal(isExitCommand(command), true);
  }
  for (const text of ['', 'exit the loop in app.js', 'quit now', 'exiting', '/exit']) {
    assert.equal(isExitCommand(text), false);
  }
});
