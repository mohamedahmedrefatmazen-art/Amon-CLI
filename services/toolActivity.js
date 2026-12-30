import path from 'node:path';

const icon = { write_file_content: '✎ Writing', edit_file: '✎ Editing', read_file: '📖 Reading', web_search: '🌐 Searching online', search: '🔍 Searching code', search_code: '🔍 Searching code', execute_terminal_command: '$', git_status: '⎇ git status', git_diff: '⎇ git diff', git_commit: '⎇ Committing', list_files: '📁 Listing files', list_project_structure: '📁 Listing files', run_tests: '🧪 Running tests' };

export function formatActivity(event) {
  const { name, args = {}, status, result } = event;
  const label = icon[name] ?? `⚙ ${name}`;
  const safeArgs = typeof args === 'string' ? (() => { try { return JSON.parse(args); } catch { return {}; } })() : args;
  const value = ['search', 'search_code', 'glob'].includes(name)
    ? safeArgs.pattern ?? ''
    : safeArgs.path ?? safeArgs.filePath ?? safeArgs.file_path ?? safeArgs.folderPath ?? safeArgs.query ?? safeArgs.command ?? safeArgs.pattern ?? '';
  let line = name === 'execute_terminal_command' ? `$ ${value}` : name === 'web_search' ? `🌐 Searching online: ${value}` : name === 'search' || name === 'search_code' ? `🔍 Searching code for "${value}"` : `${label}${value ? ` ${path.isAbsolute(value) ? path.relative(process.cwd(), value) : value}` : ''}`;
  if (name === 'git_status') line = '⎇ git status';
  if (name === 'git_diff') line = `⎇ git diff${safeArgs.staged ? ' (staged)' : ''}${safeArgs.file ? ` ${safeArgs.file}` : safeArgs.path ? ` ${safeArgs.path}` : ''}`;
  if (name === 'git_commit') line = '⎇ Committing';
  if (name === 'run_tests') line = `🧪 Running tests${safeArgs.script ? ` (${safeArgs.script})` : ''}`;
  if (name === 'glob') line = `🔍 Finding files matching "${safeArgs.pattern ?? ''}"`;
  if (name === 'read_file' && safeArgs.offset != null) {
    const first = Number(safeArgs.offset);
    const last = safeArgs.limit == null ? '?' : first + Number(safeArgs.limit) - 1;
    line += ` (lines ${first}-${last})`;
  }
  if (status === 'done') line += ' ✓';
  if (status === 'error') line += ` ✗ ${String(result ?? 'Error').split(/\r?\n/)[0]}`;
  if (status === 'refused') line += ' refused';
  if (status === 'cancelled') line += ' stopped';
  return line;
}

export function collapseOutput(output, expanded = false) {
  const normalized = String(output ?? '').replace(/^Command executed successfully:\r?\nSTDOUT:\r?\n/, '').replace(/\r?\nSTDERR:\r?\n?$/, '');
  const lines = normalized ? normalized.replace(/\r?\n$/, '').split(/\r?\n/) : [];
  if (expanded || lines.length <= 5) return { lines, more: 0 };
  return { lines: lines.slice(-5), more: lines.length - 5 };
}

export function isExpandOutputKey(input, key) {
  return Boolean(key?.ctrl && String(input).toLowerCase() === 'o');
}
