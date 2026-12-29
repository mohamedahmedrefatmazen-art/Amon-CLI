import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterSlashCommands, formatStatusBar, SLASH_COMMANDS, WELCOME_LINES } from '../services/slashCommands.js';

test('slash command filtering matches prefixes and hides commands after a space', () => {
  assert.deepEqual(filterSlashCommands('/'), SLASH_COMMANDS);
  assert.deepEqual(filterSlashCommands('/cl').map(item => item.command), ['/clear', '/clear-memory']);
  assert.deepEqual(filterSlashCommands('/x'), []);
  assert.deepEqual(filterSlashCommands('/clear '), []);
  assert.match(SLASH_COMMANDS.find(item => item.command === '/help').description, /available slash commands/);
  assert.equal(SLASH_COMMANDS.map(item => item.command).join(' '), '/model /stats /clear /clear-memory /help');
});

test('status formatter sums only session records and shortens home paths', () => {
  const status = formatStatusBar({
    model: 'auto',
    records: [{ inputTokens: 100, outputTokens: 20 }, { inputTokens: 7, outputTokens: 8 }],
    startIndex: 1,
    workingFolder: 'C:\\Users\\Ada\\project',
    homeFolder: 'C:\\Users\\Ada',
  });
  assert.equal(status, 'auto · 15 tokens · ~\\project');
});

test('status formatter middle truncates the folder to 40 characters', () => {
  const path = 'C:\\projects\\a-very-long-folder-name\\nested\\deeply\\located';
  const status = formatStatusBar({ model: 'm', records: [], workingFolder: path, homeFolder: '' });
  const folder = status.slice(status.lastIndexOf(' · ') + 3);
  assert.equal(folder.length, 40);
  assert.match(folder, /…/);
  assert.equal(folder[0], path[0]);
  assert.equal(folder.at(-1), path.at(-1));
});

test('welcome lines are exactly the two current startup lines', () => {
  assert.deepEqual(WELCOME_LINES, [
    'Amon is ready. Type @ to reference a file, / for commands.',
    "Press Esc to stop me, or type 'exit' to quit.",
  ]);
});
