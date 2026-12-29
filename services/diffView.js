import { diffLines } from 'diff';

export function buildDiff(oldText, newText, { context = 3, maxLines = 80 } = {}) {
  const oldLines = String(oldText).replace(/\r\n/g, '\n').split('\n');
  const newLines = String(newText).replace(/\r\n/g, '\n').split('\n');
  if (oldLines.at(-1) === '') oldLines.pop();
  if (newLines.at(-1) === '') newLines.pop();
  const changes = diffLines(oldLines.join('\n') + (oldLines.length ? '\n' : ''), newLines.join('\n') + (newLines.length ? '\n' : ''), { newlineIsToken: true });
  const raw = [];
  let oldLine = 1, newLine = 1;
  for (const part of changes) {
    const lines = part.value.split('\n');
    if (lines.at(-1) === '') lines.pop();
    const type = part.added ? 'add' : part.removed ? 'del' : 'ctx';
    for (const line of lines) {
      raw.push({ type, text: line, oldLine, newLine });
      if (type !== 'add') oldLine++;
      if (type !== 'del') newLine++;
    }
  }
  const changed = raw.reduce((n, item) => n + (item.type === 'ctx' ? 0 : 1), 0);
  const hunks = [];
  for (let i = 0; i < raw.length;) {
    if (raw[i].type === 'ctx') { i++; continue; }
    let start = i, end = i;
    while (end + 1 < raw.length && raw[end + 1].type !== 'ctx') end++;
    start = Math.max(0, start - context); end = Math.min(raw.length - 1, end + context);
    if (hunks.length && start <= hunks.at(-1).end) hunks.at(-1).end = end;
    else hunks.push({ start, end });
    i = end + 1;
  }
  const out = [];
  for (const h of hunks) {
    const slice = raw.slice(h.start, h.end + 1);
    const first = slice[0];
    const oldCount = slice.filter(x => x.type !== 'add').length;
    const newCount = slice.filter(x => x.type !== 'del').length;
    out.push({ type: 'hunk', text: `@@ -${first.oldLine},${oldCount} +${first.newLine},${newCount} @@` });
    for (const line of slice) out.push({ type: line.type, text: line.text });
  }
  if (out.length <= maxLines) return out;
  const clipped = out.slice(0, maxLines);
  clipped.push({ type: 'more', text: `… ${Math.max(1, changed - clipped.filter(x => x.type === 'add' || x.type === 'del').length)} more changed lines` });
  return clipped;
}
