import assert from 'node:assert/strict';
import { after, mock, test } from 'node:test';
import { makeTempDir, removeTempDir } from './helpers/tmp.js';

const cwd = process.cwd();
const dir = makeTempDir();
process.chdir(dir);
delete process.env.OPENROUTER_API_KEY;
after(() => {
  process.chdir(cwd);
  removeTempDir(dir);
});

delete process.env.GITHUB_MCP_TOKEN;
let testConfig = {};
mock.module('../services/config-service.js', { exports: { getConfig: () => testConfig } });
mock.module('../services/mcpClient.js', {
  exports: { connectToMcpServer: () => assert.fail('Unexpected MCP connection') },
});
mock.module('../services/approvalGate.js', {
  exports: { requestApproval: () => assert.fail('Unexpected approval prompt') },
});
mock.module('../services/aiClient.js', {
  exports: {
    createChatCompletionWithFallback: () => assert.fail('Unexpected model call'),
    openrouter_model_list: ['test-model'],
    getDisabledProviders: config => new Set(config.disabledProviders || []),
  },
});
const invokedTools = [];
mock.module('../services/git-tools.js', { exports: {
  gitStatus: args => { invokedTools.push(['git_status', args]); return 'status reached'; },
  gitDiff: args => { invokedTools.push(['git_diff', args]); return 'diff reached'; },
  gitCommit: args => { invokedTools.push(['git_commit', args]); return 'commit reached'; },
} });
mock.module('../services/test-runner.js', { exports: {
  runTests: args => { invokedTools.push(['run_tests', args]); return { exitCode: 0, output: 'tests reached' }; },
} });

const { getTools, getToolDefinitions } = await import('../kernel/registry.js');

const expected = {
  core: [
    'execute_terminal_command', 'git_diff', 'git_status', 'glob', 'list_files',
    'list_folder', 'list_project_structure', 'read_file', 'read_folder', 'run_tests', 'search',
  ],
  project: [
    'create_directory', 'edit_file', 'generate_project_structure', 'git_commit', 'modify_project_structure', 'write_file_content',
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
  assert.equal('edit_file' in tools, false);
});

test('core and project expose exactly their combined tools', () => {
  const tools = getTools(['core', 'project']);
  assert.deepEqual(Object.keys(tools).sort(), [...expected.core, ...expected.project].sort());
});

test('getTools defaults to the 24 available tools across the six modes', () => {
  const names = Object.keys(getTools()).sort();
  assert.equal(names.length, 24);
  assert.deepEqual(names, Object.values(expected).flat().sort());
});

test('web_search is omitted when OpenRouter has no key or is disabled', () => {
  testConfig = {};
  assert.equal('web_search' in getTools(['core']), false);
  assert.equal(getToolDefinitions(['core']).some(def => def.function.name === 'web_search'), false);

  testConfig = { openRouterApiKey: 'test-only-placeholder', disabledProviders: ['openrouter'] };
  assert.equal('web_search' in getTools(['core']), false);
  assert.equal(getToolDefinitions(['core']).some(def => def.function.name === 'web_search'), false);

  testConfig = { openRouterApiKey: 'test-only-placeholder' };
  assert.equal('web_search' in getTools(['core']), true);
  testConfig = {};
});

test('getToolDefinitions matches the tools available in each mode and by default', () => {
  for (const modes of [undefined, ...Object.keys(expected).map(mode => [mode])]) {
    const names = getToolDefinitions(modes).map(def => def.function.name);
    assert.deepEqual(names.sort(), Object.keys(getTools(modes)).sort());
  }
});

test('every tool returned by getTools has a real JSON schema with required', () => {
  testConfig = { openRouterApiKey: 'test-only-placeholder' };
  const schemas = {};
  for (const definition of getToolDefinitions()) {
    const { name, description, parameters } = definition.function;
    assert.equal(definition.type, 'function', name);
    assert.ok(description.trim() && !/^Executes /i.test(description), name);
    assert.equal(parameters.type, 'object', name);
    assert.ok(parameters.properties && typeof parameters.properties === 'object', name);
    assert.ok(Array.isArray(parameters.required), name);
    for (const key of parameters.required) {
      assert.ok(Object.hasOwn(parameters.properties, key), name + '.' + key);
    }
    schemas[name] = parameters;
  }
  assert.deepEqual(schemas.create_directory.required, ['dirPath']);
  assert.deepEqual(schemas.write_file_content.required, ['filePath', 'code']);
  assert.deepEqual(schemas.edit_file.required, ['path', 'old_string', 'new_string']);
  assert.deepEqual(schemas.read_file.required, ['filePath']);
  assert.equal(schemas.read_file.properties.offset.type, 'integer');
  assert.equal(schemas.read_file.properties.limit.type, 'integer');
  assert.deepEqual(schemas.search.required, ['pattern']);
  assert.deepEqual(schemas.web_search.required, ['query']);
  assert.equal(schemas.web_search.properties.max_results.minimum, 1);
  assert.equal(schemas.web_search.properties.max_results.maximum, 8);
  assert.deepEqual(schemas.glob.required, ['pattern']);
  assert.deepEqual(schemas.execute_terminal_command.required, ['command']);
  assert.equal(schemas.execute_terminal_command.properties.cwd.type, 'string');
  assert.deepEqual(schemas.list_files.required, []);
  assert.equal(schemas.list_files.properties.directory.type, 'string');
  assert.deepEqual(schemas.git_commit.required, ['message']);
  assert.match(getToolDefinitions().find(def => def.function.name === 'git_commit').function.description, /approval/i);
  assert.match(getToolDefinitions().find(def => def.function.name === 'git_commit').function.description, /never pushes/i);
  testConfig = {};
});

test('registered git_status and run_tests reach their implementations', async () => {
  invokedTools.length = 0;
  const tools = getTools(['core']);
  assert.equal(await tools.git_status({ path: 'src' }), 'status reached');
  assert.deepEqual(await tools.run_tests({ script: 'check' }), { exitCode: 0, output: 'tests reached' });
  assert.deepEqual(invokedTools, [
    ['git_status', { path: 'src' }],
    ['run_tests', { script: 'check' }],
  ]);
});
