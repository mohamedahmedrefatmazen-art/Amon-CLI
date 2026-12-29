import path from 'node:path';

export const SLASH_COMMANDS = [
  { command: '/model', description: 'Choose the model for this session' },
  { command: '/stats', description: 'Show token usage statistics' },
  { command: '/clear', description: 'Clear the terminal screen' },
  { command: '/clear-memory', description: 'Clear conversation memory' },
  { command: '/help', description: 'Show available slash commands' },
];

export const WELCOME_LINES = [
  'Amon is ready. Type @ to reference a file, / for commands.',
  "Press Esc to stop me, or type 'exit' to quit.",
];

export function filterSlashCommands(input) {
  if (!input.startsWith('/') || input.includes(' ')) return [];
  return SLASH_COMMANDS.filter(({ command }) => command.startsWith(input));
}

export function formatStatusBar({ model, records, startIndex = 0, workingFolder, homeFolder, maxPathLength = 40 }) {
  const tokens = records.slice(startIndex).reduce((sum, record) =>
    sum + (record.inputTokens || 0) + (record.outputTokens || 0), 0);
  let folder = workingFolder || process.cwd();
  const home = homeFolder || process.env.USERPROFILE || process.env.HOME || '';
  if (home && (folder === home || folder.startsWith(`${home}${path.sep}`))) {
    folder = `~${folder.slice(home.length)}`;
  }
  if (folder.length > maxPathLength) {
    const remaining = maxPathLength - 1;
    const left = Math.ceil(remaining / 2);
    const right = Math.floor(remaining / 2);
    folder = `${folder.slice(0, left)}…${folder.slice(-right)}`;
  }
  return `${model} · ${tokens} tokens · ${folder}`;
}
