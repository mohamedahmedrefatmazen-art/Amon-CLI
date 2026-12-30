import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE_DIR = path.resolve(SCRIPT_DIR, '..');
const DEFAULT_ENV_PATH = path.join(PACKAGE_DIR, '.env');

export function parseFigmaTarget(input) {
  if (!input) throw new Error('Provide a Figma file key or URL.');
  let key = input;
  let nodeId;
  if (/^https?:\/\//i.test(input)) {
    let url;
    try { url = new URL(input); } catch { throw new Error('Invalid Figma URL.'); }
    if (!/(^|\.)figma\.com$/i.test(url.hostname)) throw new Error('URL must be on figma.com.');
    const parts = url.pathname.split('/').filter(Boolean);
    const kindIndex = parts.findIndex((part) => part === 'file' || part === 'design');
    if (kindIndex < 0 || !parts[kindIndex + 1]) throw new Error('Figma URL must include a file key.');
    key = parts[kindIndex + 1];
    nodeId = url.searchParams.get('node-id') || undefined;
  }
  if (!/^[A-Za-z0-9:_-]+$/.test(key)) throw new Error('Invalid Figma file key.');
  if (nodeId) nodeId = normalizeNodeId(nodeId);
  return { key, nodeId };
}

export function normalizeNodeId(id) {
  return String(id).trim().replace(/-/g, ':');
}

export function parseVariantName(name) {
  const properties = {};
  for (const item of String(name || '').split(',')) {
    const separator = item.indexOf('=');
    if (separator < 1) continue;
    properties[item.slice(0, separator).trim()] = item.slice(separator + 1).trim();
  }
  return properties;
}

function rgba(color, opacity = 1) {
  if (!color) return null;
  const r = Math.round((color.r || 0) * 255);
  const g = Math.round((color.g || 0) * 255);
  const b = Math.round((color.b || 0) * 255);
  const a = Math.max(0, Math.min(1, (color.a ?? 1) * opacity));
  const hex = `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
  return { hex, rgba: `rgba(${r}, ${g}, ${b}, ${Number(a.toFixed(4))})` };
}

function normalizePaint(paint) {
  const result = { type: paint.type, visible: paint.visible !== false, opacity: paint.opacity ?? 1 };
  if (paint.color) Object.assign(result, rgba(paint.color, paint.opacity ?? 1));
  if (paint.gradientStops) result.gradientStops = paint.gradientStops.map((stop) => ({ position: stop.position, ...rgba(stop.color) }));
  if (paint.imageRef) result.imageRef = paint.imageRef;
  return result;
}

function normalizeEffect(effect) {
  return {
    type: effect.type,
    visible: effect.visible !== false,
    radius: effect.radius,
    spread: effect.spread,
    offset: effect.offset,
    color: effect.color ? rgba(effect.color) : undefined,
    blendMode: effect.blendMode,
  };
}

function fontWeight(style) {
  const weights = { Thin: 100, ExtraLight: 200, Light: 300, Regular: 400, Medium: 500, SemiBold: 600, Bold: 700, ExtraBold: 800, Black: 900 };
  return weights[style] ?? (/^\d+$/.test(String(style)) ? Number(style) : style);
}

function normalizeText(node) {
  const style = node.style || {};
  return {
    id: node.id,
    name: node.name,
    characters: node.characters ?? '',
    fontFamily: style.fontFamily,
    fontSize: style.fontSize,
    fontWeight: fontWeight(style.fontWeight),
    lineHeight: style.lineHeightPx ?? (style.lineHeightPercent !== undefined ? `${style.lineHeightPercent}%` : style.lineHeightUnit),
    letterSpacing: style.letterSpacing,
    textAlignHorizontal: style.textAlignHorizontal,
    styleId: node.styles?.TEXT ?? node.styles?.text ?? node.textStyleId,
  };
}

function collectText(node, output = []) {
  if (node.type === 'TEXT') output.push(normalizeText(node));
  for (const child of node.children || []) collectText(child, output);
  return output;
}

function collectStyleIds(node, output = {}) {
  for (const [kind, id] of Object.entries(node.styles || {})) {
    if (id) (output[kind] ||= new Set()).add(id);
  }
  for (const [kind, field] of [['FILL', 'fillStyleId'], ['STROKE', 'strokeStyleId'], ['EFFECT', 'effectStyleId'], ['GRID', 'gridStyleId'], ['TEXT', 'textStyleId']]) {
    if (node[field]) (output[kind] ||= new Set()).add(node[field]);
  }
  for (const child of node.children || []) collectStyleIds(child, output);
  return output;
}

function nodeLayout(node) {
  return {
    layoutMode: node.layoutMode,
    paddingLeft: node.paddingLeft,
    paddingRight: node.paddingRight,
    paddingTop: node.paddingTop,
    paddingBottom: node.paddingBottom,
    itemSpacing: node.itemSpacing,
    primaryAxisAlignItems: node.primaryAxisAlignItems,
    counterAxisAlignItems: node.counterAxisAlignItems,
    layoutWrap: node.layoutWrap,
  };
}

function nodeVisuals(node) {
  return {
    fills: (node.fills || []).map(normalizePaint),
    strokes: (node.strokes || []).map(normalizePaint),
    strokeWeight: node.strokeWeight,
    effects: (node.effects || []).map(normalizeEffect),
    cornerRadius: node.cornerRadius,
    rectangleCornerRadii: node.rectangleCornerRadii,
  };
}

function propertyDefinitions(definitions = {}) {
  return Object.fromEntries(Object.entries(definitions).map(([name, definition]) => [name, {
    type: definition.type,
    defaultValue: definition.defaultValue,
    variantOptions: definition.variantOptions,
    preferredValues: definition.preferredValues,
    description: definition.description,
  }]));
}

function makeVariant(node, parentPath, definitions) {
  const styleIds = collectStyleIds(node);
  return {
    id: node.id,
    name: node.name,
    properties: parseVariantName(node.name),
    path: [...parentPath, node.name],
    width: node.absoluteBoundingBox?.width,
    height: node.absoluteBoundingBox?.height,
    layout: nodeLayout(node),
    ...nodeVisuals(node),
    texts: collectText(node),
    styleIds: Object.fromEntries(Object.entries(styleIds).map(([key, values]) => [key, [...values]])),
    componentPropertyDefinitions: propertyDefinitions(definitions),
  };
}

function rootDocument(payload) {
  if (payload.document) return payload.document;
  const first = Object.values(payload.nodes || {}).find((entry) => entry.document);
  return first?.document;
}

export function normalizeFigma(payload) {
  const document = rootDocument(payload) || { children: [] };
  const fileComponents = payload.components || {};
  const componentSets = payload.componentSets || {};
  const components = [];
  const visited = new Set();

  function visit(node, parentPath = []) {
    const currentPath = [...parentPath, node.name].filter(Boolean);
    if (node.type === 'COMPONENT_SET') {
      const definitions = node.componentPropertyDefinitions || {};
      const variants = (node.children || []).filter((child) => child.type === 'COMPONENT').map((child) => makeVariant(child, currentPath, definitions));
      components.push({ id: node.id, name: node.name, type: 'COMPONENT_SET', path: currentPath, componentPropertyDefinitions: propertyDefinitions(definitions), variants });
      visited.add(node.id);
      for (const variant of variants) visited.add(variant.id);
    } else if (node.type === 'COMPONENT' && !visited.has(node.id)) {
      const metadata = fileComponents[node.id] || {};
      components.push({ id: node.id, name: node.name, type: 'COMPONENT', path: currentPath, componentPropertyDefinitions: propertyDefinitions(node.componentPropertyDefinitions || {}), variants: [makeVariant(node, parentPath, node.componentPropertyDefinitions || {})], description: metadata.description });
      visited.add(node.id);
    }
    for (const child of node.children || []) visit(child, currentPath);
  }
  visit(document);

  // Some node responses expose component metadata separately from the selected tree.
  for (const [id, metadata] of Object.entries(fileComponents)) {
    if (visited.has(id) || !metadata.name) continue;
    const node = findNode(document, id);
    if (node?.type === 'COMPONENT') {
      components.push({ id, name: node.name, type: 'COMPONENT', path: findPath(document, id), componentPropertyDefinitions: propertyDefinitions(node.componentPropertyDefinitions || {}), variants: [makeVariant(node, findPath(document, id).slice(0, -1), node.componentPropertyDefinitions || {})], description: metadata.description });
    }
  }

  const styleUsage = collectStyleIds(document);
  const styles = normalizeStyles(payload, components).map((style) => ({
    ...style,
    usedBy: [...(styleUsage[style.styleType] || [])].includes(style.id),
  }));
  return { components, styles };
}

function findNode(node, id) {
  if (node.id === id) return node;
  for (const child of node.children || []) { const found = findNode(child, id); if (found) return found; }
}

function findPath(node, id, trail = []) {
  const next = [...trail, node.name].filter(Boolean);
  if (node.id === id) return next;
  for (const child of node.children || []) { const found = findPath(child, id, next); if (found) return found; }
  return [];
}

function normalizeStyles(payload, components) {
  const rawStyles = payload.styles || {};
  const allNodes = [];
  function walk(node) { allNodes.push(node); for (const child of node.children || []) walk(child); }
  const doc = rootDocument(payload); if (doc) walk(doc);
  return Object.entries(rawStyles).map(([id, style]) => {
    const uses = [];
    for (const node of allNodes) {
      const ids = node.styles || {};
      const kind = style.styleType;
      if (ids[kind] === id || node[`${kind.toLowerCase()}StyleId`] === id) uses.push({ id: node.id, name: node.name, type: node.type });
    }
    const record = { id, name: style.name, styleType: style.styleType, description: style.description, remote: style.remote, nodes: uses };
    const sampleNode = uses.map((use) => allNodes.find((node) => node.id === use.id)).find(Boolean);
    if (style.styleType === 'FILL' && sampleNode) record.value = (sampleNode.fills || []).map(normalizePaint);
    if (style.styleType === 'TEXT' && sampleNode) record.value = normalizeText(sampleNode);
    if (style.styleType === 'EFFECT' && sampleNode) record.value = (sampleNode.effects || []).map(normalizeEffect);
    if (style.styleType === 'GRID' && sampleNode) record.value = sampleNode.layoutGrids || [];
    return record;
  });
}

export function parseArgs(argv) {
  const positional = [];
  const options = { nodes: [], out: 'figma', images: false, scale: 2 };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--images') options.images = true;
    else if (arg === '--nodes' || arg === '--out' || arg === '--scale') {
      const value = argv[++index];
      if (!value) throw new Error(`Missing value for ${arg}.`);
      if (arg === '--nodes') options.nodes = value.split(',').map(normalizeNodeId).filter(Boolean);
      if (arg === '--out') options.out = value;
      if (arg === '--scale') { options.scale = Number(value); if (!Number.isFinite(options.scale) || options.scale <= 0) throw new Error('--scale must be a positive number.'); }
    } else if (arg.startsWith('--')) throw new Error(`Unknown option: ${arg}`);
    else positional.push(arg);
  }
  if (positional.length !== 1) throw new Error('Usage: node scripts/figma-pull.js <fileKeyOrFigmaUrl> [--nodes id1,id2] [--out figma] [--images] [--scale 2]');
  const target = parseFigmaTarget(positional[0]);
  if (!options.nodes.length && target.nodeId) options.nodes = [target.nodeId];
  return { ...target, ...options };
}

export function parseEnvToken(text) {
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?FIGMA_ACCESS_TOKEN\s*=\s*(.*?)\s*$/);
    if (match) return match[1].replace(/^(['"])(.*)\1$/, '$2');
  }
  return undefined;
}

export async function loadToken(envPath = DEFAULT_ENV_PATH) {
  if (process.env.FIGMA_ACCESS_TOKEN) return process.env.FIGMA_ACCESS_TOKEN;
  try { return parseEnvToken(await fs.readFile(envPath, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return undefined; throw new Error('Could not read the Amon environment file.'); }
}

function retryDelay(response, attempt) {
  const header = response.headers?.get?.('retry-after');
  if (header) {
    const seconds = Number(header);
    if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
    const date = Date.parse(header);
    if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  }
  return Math.min(1000 * (2 ** attempt), 16000);
}

async function request(url, token, fetchImpl = globalThis.fetch, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    let response;
    try { response = await fetchImpl(url, { headers: { 'X-Figma-Token': token } }); }
    catch { throw new Error('Figma request failed. Check the connection and try again.'); }
    if (response.status === 429) {
      if (attempt === 4) throw new Error('Figma rate limit persisted after 5 attempts.');
      await sleep(retryDelay(response, attempt));
      continue;
    }
    if (response.status === 403) throw new Error('Figma token invalid or no access to this file.');
    if (response.status === 404) throw new Error('Figma file not found.');
    if (!response.ok) throw new Error(`Figma request failed with HTTP ${response.status}.`);
    return response;
  }
  throw new Error('Figma request failed.');
}

async function getJson(url, token, fetchImpl, sleep) {
  const response = await request(url, token, fetchImpl, sleep);
  try { return await response.json(); } catch { throw new Error('Figma returned invalid JSON.'); }
}

function safeSlug(value) {
  return String(value || 'default').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'default';
}

function componentSlug(component) { return safeSlug(component.name); }

export async function pullFigma({ key, nodes = [], out = 'figma', images = false, scale = 2, token, fetchImpl = globalThis.fetch, sleep }) {
  if (!token) throw new Error('FIGMA_ACCESS_TOKEN is missing. Add FIGMA_ACCESS_TOKEN to dga-ui/.env or set it as an environment variable.');
  const outputDir = path.resolve(PACKAGE_DIR, out);
  const encodedKey = encodeURIComponent(key);
  const endpoint = nodes.length
    ? `https://api.figma.com/v1/files/${encodedKey}/nodes?ids=${encodeURIComponent(nodes.join(','))}`
    : `https://api.figma.com/v1/files/${encodedKey}`;
  const payload = await getJson(endpoint, token, fetchImpl, sleep);
  await fs.mkdir(path.join(outputDir, 'raw'), { recursive: true });
  await fs.writeFile(path.join(outputDir, 'raw', nodes.length ? 'nodes.json' : 'file.json'), `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  const normalized = normalizeFigma(payload);
  normalized.styles = normalizeStyles(payload, normalized.components);
  await fs.mkdir(outputDir, { recursive: true });
  await fs.writeFile(path.join(outputDir, 'components.json'), `${JSON.stringify(normalized.components, null, 2)}\n`, 'utf8');
  await fs.writeFile(path.join(outputDir, 'styles.json'), `${JSON.stringify(normalized.styles, null, 2)}\n`, 'utf8');

  let imageCount = 0;
  if (images) imageCount = await downloadImages(normalized.components, key, outputDir, token, scale, fetchImpl, sleep);
  const variantCount = normalized.components.reduce((sum, component) => sum + component.variants.length, 0);
  return { componentSets: normalized.components.filter((component) => component.type === 'COMPONENT_SET').length, variants: variantCount, styles: normalized.styles.length, images: imageCount };
}

async function downloadImages(components, key, outputDir, token, scale, fetchImpl, sleep) {
  const entries = components.flatMap((component) => component.variants.map((variant) => ({ component, variant, file: path.join(outputDir, 'images', componentSlug(component), `${safeSlug(variant.name)}.png`) })));
  const pending = [];
  for (const entry of entries) {
    try { await fs.access(entry.file); } catch { pending.push(entry); }
  }
  let downloaded = entries.length - pending.length;
  for (let offset = 0; offset < pending.length; offset += 50) {
    const batch = pending.slice(offset, offset + 50);
    const ids = batch.map(({ variant }) => variant.id);
    const url = `https://api.figma.com/v1/images/${encodeURIComponent(key)}?ids=${encodeURIComponent(ids.join(','))}&format=png&scale=${encodeURIComponent(scale)}`;
    const response = await getJson(url, token, fetchImpl, sleep);
    const imageMap = response.images || {};
    for (const entry of batch) {
      const imageUrl = imageMap[entry.variant.id];
      if (!imageUrl) continue;
      let imageResponse;
      try { imageResponse = await fetchImpl(imageUrl); } catch { throw new Error('Could not download a Figma image.'); }
      if (!imageResponse.ok) throw new Error(`Figma image download failed with HTTP ${imageResponse.status}.`);
      await fs.mkdir(path.dirname(entry.file), { recursive: true });
      await fs.writeFile(entry.file, Buffer.from(await imageResponse.arrayBuffer()));
      downloaded += 1;
    }
  }
  return downloaded;
}

export async function main(argv = process.argv.slice(2)) {
  let options;
  try { options = parseArgs(argv); }
  catch (error) { console.error(error.message); return 1; }
  const token = await loadToken();
  if (!token) {
    console.error('FIGMA_ACCESS_TOKEN is missing. Add FIGMA_ACCESS_TOKEN to dga-ui/.env or set it as an environment variable.');
    return 1;
  }
  try {
    const summary = await pullFigma({ ...options, token });
    console.log(`${summary.componentSets} component sets, ${summary.variants} variants, ${summary.styles} styles, ${summary.images} images.`);
    return 0;
  } catch (error) {
    // Errors from fetch or Figma must never reflect the request headers or token.
    console.error(error.message);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exitCode = await main();
}
