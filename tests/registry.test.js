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

const expected = {
  core: [
    'execute_terminal_command', 'list_files', 'list_folder',
    'list_project_structure', 'read_file', 'read_folder',
  ],
  project: [
    'generate_project_structure', 'modify_file', 'modify_project_structure', 'write_file_content',
  ],
  figma: ['read_figma_design'],
  dga: ['apply_dga_skill', 'apply_dga_standard', 'generate_dga_component'],
  planning: ['propose_plan'],
  misc: ['extract_user_stories_from_file', 'load_ncr_file'],
};

for (const [mode, names] of Object.entries(expected)) {
  test(`getTools returns exactly the ${mode} tools`, () => {
    const tools = getTools([mode]);
    assert.deepEqual(Object.keys(tools).sort(), names);
    for (const name of names) assert.equal(typeof tools[name], 'function', name);
  });
}

test('core excludes project file writes and modifications', () => {
  const tools = getTools(['core']);
  assert.equal('write_file_content' in tools, false);
  assert.equal('modify_file' in tools, false);
});

test('core and project expose exactly their combined tools', () => {
  const tools = getTools(['core', 'project']);
  assert.deepEqual(Object.keys(tools).sort(), [...expected.core, ...expected.project].sort());
});

test('getTools defaults to all 17 tools across the six modes', () => {
  const names = Object.keys(getTools()).sort();
  assert.equal(names.length, 17);
  assert.deepEqual(names, Object.values(expected).flat().sort());
});

// getToolDefinitions is currently broken and unused. Phase 1 item 1.1 covers schemas.
test('getToolDefinitions throws because the definition map is missing', () => {
  assert.throws(() => getToolDefinitions(), {
    name: 'ReferenceError',
    message: /TOOL_DEFINITIONS_BY_NAME/,
  });
});

test.todo('every tool returned by getTools has a real JSON schema with required');
