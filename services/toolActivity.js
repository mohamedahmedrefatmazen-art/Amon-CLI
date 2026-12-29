import path from 'node:path';

const icon = { write_file_content: '✎ Writing', edit_file: '✎ Editing', read_file: '📖 Reading', web_search: '🌐 Searching online', search: '🔍 Searching code', search_code: '🔍 Searching code', execute_terminal_command: '$', git_status: '⎇ git status', git_diff: '⎇ git diff', git_commit: '⎇ git commit', list_files: '📁 Listing files', list_project_structure: '📁 Listing files', run_tests: '▶ Running tests' };

export function formatActivity(event) {
  const { name, args = {}, status, result } = event;
  const label = icon[name] ?? `⚙ ${name}`;
  const value = args.path ?? args.filePath ?? args.file_path ?? args.folderPath ?? args.query ?? args.command ?? args.pattern ?? '';
  let line = name === 'execute_terminal_command' ? `$ ${value}` : name === 'web_search' ? `🌐 Searching online: ${value}` : name === 'search' || name === 'search_code' ? `🔍 Searching code for "${value}"` : `${label}${value ? ` ${path.isAbsolute(value) ? path.relative(process.cwd(), value) : value}` : ''}`;
  if (name === 'read_file' && args.start_line) line += ` (lines ${args.start_line}-${args.end_line ?? '?'})`;
  if (status === 'done') line += ' ✓';
  if (status === 'error') line += ` ✗ ${String(result ?? 'Error').split(/\r?\n/)[0]}`;
  if (status === 'refused') line += ' refused';
  if (status === 'cancelled') line += ' stopped';
  return line;
}

export function collapseOutput(output, expanded = false) {
  const lines = String(output ?? '').split(/\r?\n/);
  if (expanded || lines.length <= 5) return { lines, more: 0 };
  return { lines: lines.slice(-5), more: lines.length - 5 };
}
