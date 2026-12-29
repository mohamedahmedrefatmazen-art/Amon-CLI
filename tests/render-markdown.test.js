import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stripVTControlCharacters } from 'node:util';
import { renderMarkdown } from '../services/renderMarkdown.js';

test('renders headings, emphasis, lists and highlighted fenced code', () => {
  const previousForceColor = process.env.FORCE_COLOR;
  process.env.FORCE_COLOR = '1';
  let result;
  try {
    result = renderMarkdown('# Heading\n\n**bold** and *italic*\n\n- item\n\n```js\nconst answer = 42;\n```', 80);
  } finally {
    if (previousForceColor === undefined) delete process.env.FORCE_COLOR;
    else process.env.FORCE_COLOR = previousForceColor;
  }
  assert.match(result, /Heading/);
  assert.match(result, /bold/);
  assert.match(result, /item/);
  assert.match(stripVTControlCharacters(result), /const answer = 42;/);
  assert.doesNotMatch(result, /\*\*|```/);
  assert.match(result, /\u001b\[/);
});

test('plain text keeps its words', () => {
  const text = 'A plain reply with no formatting.';
  assert.match(renderMarkdown(text), /A plain reply with no formatting\./);
});

test('keeps full URLs in list links', () => {
  const url = 'https://example.com/docs?q=full-url';
  assert.ok(renderMarkdown(`- [Sources](${url})`, 80).includes(url));
});

test('returns the original input when rendering throws', () => {
  const text = { toString() { throw new Error('cannot stringify'); } };
  assert.equal(renderMarkdown(text), text);
});
