import { Marked } from 'marked';
import { markedTerminal } from 'marked-terminal';

export function renderMarkdown(text, width) {
  try {
    const terminalWidth = Number.isFinite(width) && width > 0
      ? width
      : (Number.isFinite(process.stdout.columns) && process.stdout.columns > 0 ? process.stdout.columns : 100);
    const parser = new Marked();
    parser.use(markedTerminal({ width: Math.max(20, terminalWidth - 4), reflowText: true, hyperlinks: false }));
    return String(parser.parse(text)).replace(/\n+$/, '');
  } catch {
    return text;
  }
}
