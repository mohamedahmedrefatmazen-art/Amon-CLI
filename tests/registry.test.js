import assert from 'node:assert/strict';
import { after, mock, test } from 'node:test';
import { makeTempDir, removeTempDir } from './helpers/tmp.js';

const cwd = process.cwd();
const dir = makeTempDir();
process.chdir(dir);
after(() => {
  process.chdir(cwd);
  removeTempDir(dir);
});

delete process.env.GITHUB_MCP_TOKEN;
mock.module('../services/config-service.js', { exports: { getConfig: () => ({}) } });
mock.module('../services/mcpClient.js', {
  exports: { connectToMcpServer: () => assert.fail('Unexpected MCP connection') },
});
mock.module('../services/approvalGate.js', {
  exports: { requestApproval: () => assert.fail('Unexpected approval prompt') },
});
mock.module('../services/aiClient.js', {
  exports: { createChatCompletionWithFallback: () => assert.fail('Unexpected model call') },
});

const { getTools, getToolDefinitions } = await import('../kernel/registry.js');

const coreNames = ['read_file', 'list_files', 'execute_terminal_command'];

test('core includes file access and terminal commands', () => {
  const tools = getTools(['core']);
  for (const name of coreNames) assert.equal(typeof tools[name], 'function', name);
});

test('project adds writing and modification to core', () => {
  const tools = getTools(['core', 'project']);
  for (const name of [...coreNames, 'write_file_content', 'modify_file']) {
    assert.equal(typeof tools[name], 'function', name);
  }
});

test('getTools defaults to the union of all six modes', () => {
  const modes = ['core', 'project', 'figma', 'dga', 'planning', 'misc'];
  const union = Object.assign({}, ...modes.map(mode => getTools([mode])));
  assert.deepEqual(getTools(), union);
});

// getToolDefinitions is currently broken and unused. Phase 1 item 1.1 covers schemas.
test('getToolDefinitions throws because the definition map is missing', () => {
  assert.throws(() => getToolDefinitions(), {
    name: 'ReferenceError',
    message: /TOOL_DEFINITIONS_BY_NAME/,
  });
});

test.todo('every tool returned by getTools has a real JSON schema with required');
