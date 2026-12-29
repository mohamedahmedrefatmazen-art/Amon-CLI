import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatActivity, collapseOutput } from '../services/toolActivity.js';

test('formats all common tools and statuses', () => {
  assert.equal(formatActivity({ name: 'write_file_content', args: { filePath: 'src/app.ts' } }), '✎ Writing src/app.ts');
  assert.equal(formatActivity({ name: 'edit_file', args: { path: 'src/app.ts' } }), '✎ Editing src/app.ts');
  assert.equal(formatActivity({ name: 'read_file', args: { path: 'src/app.ts', start_line: 1, end_line: 80 } }), '📖 Reading src/app.ts (lines 1-80)');
  assert.equal(formatActivity({ name: 'search_code', args: { pattern: 'TODO' } }), '🔍 Searching code for "TODO"');
  assert.equal(formatActivity({ name: 'web_search', args: { query: 'release' } }), '🌐 Searching online: release');
  assert.equal(formatActivity({ name: 'execute_terminal_command', args: { command: 'npm install' } }), '$ npm install');
  assert.equal(formatActivity({ name: 'git_status' }), '⎇ git status');
  assert.equal(formatActivity({ name: 'list_files' }), '📁 Listing files');
  assert.equal(formatActivity({ name: 'read_file', status: 'done' }), '📖 Reading ✓');
  assert.equal(formatActivity({ name: 'read_file', status: 'error', result: 'bad\nmore' }), '📖 Reading ✗ bad');
  assert.equal(formatActivity({ name: 'read_file', status: 'refused' }), '📖 Reading refused');
  assert.equal(formatActivity({ name: 'read_file', status: 'cancelled' }), '📖 Reading stopped');
});

test('collapses long output to its last five lines', () => {
  assert.deepEqual(collapseOutput(Array.from({ length: 12 }, (_, i) => `line ${i + 1}`).join('\n')), {
    lines: ['line 8', 'line 9', 'line 10', 'line 11', 'line 12'], more: 7,
  });
  assert.deepEqual(collapseOutput('one\ntwo\nthree'), { lines: ['one', 'two', 'three'], more: 0 });
});
