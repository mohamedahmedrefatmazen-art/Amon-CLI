import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  loadToken, normalizeFigma, parseArgs, parseEnvToken, parseFigmaTarget,
  parseVariantName, pullFigma,
} from '../scripts/figma-pull.js';

const FIXTURE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const payload = JSON.parse(await fs.readFile(path.join(FIXTURE_DIR, 'file.json'), 'utf8'));
const response = (status, json, headers = {}) => ({
  status,
  ok: status >= 200 && status < 300,
  headers: { get: (name) => headers[name.toLowerCase()] ?? null },
  json: async () => json,
});

test('parses Figma file URLs, node-id and bare keys', () => {
  assert.deepEqual(parseFigmaTarget('https://www.figma.com/design/Abc123/DGA?node-id=12-34'), { key: 'Abc123', nodeId: '12:34' });
  assert.deepEqual(parseFigmaTarget('https://www.figma.com/file/Abc123/name?node-id=1%3A2'), { key: 'Abc123', nodeId: '1:2' });
  assert.deepEqual(parseFigmaTarget('Abc123'), { key: 'Abc123', nodeId: undefined });
  assert.deepEqual(parseArgs(['Abc123', '--nodes', '1-2,3:4', '--out', 'tmp-out', '--images', '--scale', '3']), {
    key: 'Abc123', nodeId: undefined, nodes: ['1:2', '3:4'], out: 'tmp-out', images: true, scale: 3,
  });
});

test('parses variant property names', () => {
  assert.deepEqual(parseVariantName('State=Hover, Size=Large'), { State: 'Hover', Size: 'Large' });
});

test('normalizes component sets, standalone components, layout, visuals, text and style ids', () => {
  const normalized = normalizeFigma(payload);
  assert.equal(normalized.components.length, 2);
  const button = normalized.components.find((item) => item.name === 'Button');
  assert.equal(button.type, 'COMPONENT_SET');
  assert.equal(button.path.join('/'), 'Document/Components/Buttons/Button');
  assert.deepEqual(button.variants[0].properties, { State: 'Default', Size: 'Large' });
  assert.equal(button.variants[0].width, 132);
  assert.equal(button.variants[0].layout.itemSpacing, 8);
  assert.equal(button.variants[0].fills[0].hex, '#1a33cc');
  assert.equal(button.variants[0].fills[0].rgba, 'rgba(26, 51, 204, 1)');
  assert.deepEqual(button.componentPropertyDefinitions['Label#123'], { type: 'TEXT', defaultValue: 'Continue', variantOptions: undefined, preferredValues: undefined, description: undefined });
  assert.deepEqual(button.variants[0].texts[0], {
    id: '3:2', name: 'Label', characters: 'Continue', fontFamily: 'Inter', fontSize: 16,
    fontWeight: 600, lineHeight: 24, letterSpacing: 0.2, textAlignHorizontal: undefined, styleId: 'S:text',
  });
  assert.deepEqual(button.variants[0].styleIds.FILL, ['S:fill', 'S:white']);
  assert.equal(normalized.components.find((item) => item.name === 'Logo').type, 'COMPONENT');
});

test('normalizes styles and their use sites', () => {
  const normalized = normalizeFigma(payload);
  assert.equal(normalized.styles.length, 5);
  assert.deepEqual(normalized.styles.find((style) => style.id === 'S:text').nodes, [{ id: '3:2', name: 'Label', type: 'TEXT' }]);
  assert.deepEqual(normalized.styles.find((style) => style.id === 'S:fill').nodes, [{ id: '3:1', name: 'State=Default, Size=Large', type: 'COMPONENT' }]);
});

test('parses local .env content and loads only the package token file', async () => {
  assert.equal(parseEnvToken('OTHER=x\nFIGMA_ACCESS_TOKEN="secret value"\n'), 'secret value');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dga-ui-env-'));
  const envPath = path.join(dir, '.env');
  await fs.writeFile(envPath, 'FIGMA_ACCESS_TOKEN=local-secret\n');
  assert.equal(await loadToken(envPath), 'local-secret');
  await fs.rm(dir, { recursive: true, force: true });
});

test('missing token reports where to configure it without making a request', async () => {
  let calls = 0;
  await assert.rejects(pullFigma({ key: 'abc', token: '', fetchImpl: async () => { calls += 1; } }), /add FIGMA_ACCESS_TOKEN to dga-ui\/\.env or set it as an environment variable/i);
  assert.equal(calls, 0);
});

test('retries 429 using Retry-After and saves raw and normalized fixture output without leaking the token', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dga-ui-pull-'));
  const token = 'do-not-leak-this-token';
  let calls = 0;
  const fetchImpl = async (url, init) => {
    calls += 1;
    assert.equal(init.headers['X-Figma-Token'], token);
    if (calls === 1) return response(429, {}, { 'retry-after': '0' });
    assert.equal(String(url), 'https://api.figma.com/v1/files/file-key');
    return response(200, payload);
  };
  const waits = [];
  const summary = await pullFigma({ key: 'file-key', out: dir, token, fetchImpl, sleep: async (ms) => waits.push(ms) });
  assert.deepEqual(summary, { componentSets: 1, variants: 3, styles: 5, images: 0 });
  assert.equal(calls, 2);
  assert.deepEqual(waits, [0]);
  const files = await fs.readdir(dir, { recursive: true });
  assert.ok(files.some((file) => file.replaceAll('\\', '/') === 'raw/file.json'));
  for (const relative of files) {
    const filePath = path.join(dir, relative);
    if ((await fs.stat(filePath)).isFile()) {
      const content = await fs.readFile(filePath);
      assert.equal(content.includes(Buffer.from(token)), false);
    }
  }
  await fs.rm(dir, { recursive: true, force: true });
});

test('uses the nodes endpoint when ids are provided', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dga-ui-nodes-'));
  let calledUrl;
  const fetchImpl = async (url) => { calledUrl = String(url); return response(200, payload); };
  await pullFigma({ key: 'file-key', nodes: ['1:2', '3:4'], out: dir, token: 'x', fetchImpl });
  assert.equal(calledUrl, 'https://api.figma.com/v1/files/file-key/nodes?ids=1%3A2%2C3%3A4');
  assert.ok((await fs.readdir(path.join(dir, 'raw'))).includes('nodes.json'));
  await fs.rm(dir, { recursive: true, force: true });
});

test('maps 403 and 404 to safe messages', async () => {
  for (const [status, message] of [[403, /token invalid or no access to this file/i], [404, /file not found/i]]) {
    await assert.rejects(pullFigma({ key: 'abc', token: 'secret', fetchImpl: async () => response(status, {}) }), message);
  }
});

test('downloads PNGs in batches and skips files already present', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dga-ui-images-'));
  const existing = path.join(dir, 'images', 'button', 'state-default-size-large.png');
  await fs.mkdir(path.dirname(existing), { recursive: true });
  await fs.writeFile(existing, Buffer.from('already-here'));
  let imageApiCalls = 0;
  let binaryCalls = 0;
  const fetchImpl = async (url, init) => {
    if (String(url).startsWith('https://api.figma.com/v1/files/')) return response(200, payload);
    if (String(url).startsWith('https://api.figma.com/v1/images/')) {
      imageApiCalls += 1;
      assert.match(String(url), /format=png&scale=2$/);
      return response(200, { images: { '3:3': 'https://images.example/hover.png', '5:0': 'https://images.example/logo.png' } });
    }
    binaryCalls += 1;
    return { ok: true, arrayBuffer: async () => Uint8Array.from([137, 80, 78, 71]).buffer };
  };
  const summary = await pullFigma({ key: 'abc', out: dir, token: 'secret', images: true, fetchImpl });
  assert.equal(summary.images, 3);
  assert.equal(imageApiCalls, 1);
  assert.equal(binaryCalls, 2);
  assert.deepEqual(await fs.readFile(existing), Buffer.from('already-here'));
  await fs.rm(dir, { recursive: true, force: true });
});

test('does not include token values in error messages', async () => {
  const secret = 'secret-must-not-appear';
  await assert.rejects(pullFigma({ key: 'abc', token: secret, fetchImpl: async () => { throw new Error(`failed with ${secret}`); } }), (error) => {
    assert.doesNotMatch(error.message, new RegExp(secret));
    return /Figma request failed/.test(error.message);
  });
});
