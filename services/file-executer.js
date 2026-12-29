import { tool } from "@langchain/core/tools";
import { z } from "zod";
import fs from 'fs/promises';
import path from 'path';
import chalk from "chalk";
import { APP_DATA_DIR, PROJECT_ROOT } from "../config.js";
import { requestApproval } from "./approvalGate.js";
import boxen from 'boxen';
import { buildDiff } from './diffView.js';

async function resolveProjectRoot(outputRootDir, name) {
  const root = await resolveInsideProject(outputRootDir);
  if (root.error) return root;
  return resolveInsideProject(name, root.resolved);
}

// Resolve the entire tree before prompting so a bad last entry leaves no partial project.
async function planBlueprint(blueprint, projectPath, signal) {
  const entries = [];
  async function visit(item, parent) {
    if (signal?.aborted) return cancelled();
    if (!item?.name) return;
    const { resolved, error } = await resolveInsideProject(item.name, projectPath, parent);
    if (error) return error;
    entries.push({ type: item.type, target: resolved, content: item.code || item.content || '' });
    if (item.type === 'directory' && Array.isArray(item.contents)) {
      for (const child of item.contents) {
        const failure = await visit(child, resolved);
        if (failure) return failure;
      }
    }
  }
  for (const item of blueprint.directories ?? []) {
    const error = await visit(typeof item === 'string' ? { name: item, type: 'directory' } : item, projectPath);
    if (error) return { error };
  }
  for (const file of blueprint.files ?? []) {
    if (signal?.aborted) return { error: cancelled() };
    const placeholder = typeof file === 'string';
    const name = placeholder ? file : file?.path;
    if (!name) continue;
    const { resolved, error } = await resolveInsideProject(name, projectPath);
    if (error) return { error };
    entries.push({ type: 'file', target: resolved, placeholder, content: file.content || file.code || '' });
  }
  return { entries };
}

function cancelled(results = []) {
  return ['Cancelled by user.', ...results].join('\n');
}

// The approval UI may settle after the kernel has already stopped.
async function approve(description, signal, diff) {
  if (!signal) return diff ? requestApproval(description, { diff }) : requestApproval(description);
  if (signal.aborted) return false;
  const { promise, resolve } = Promise.withResolvers();
  const stop = () => resolve(false);
  signal.addEventListener('abort', stop, { once: true });
  try {
    return await Promise.race([promise, requestApproval(description, { signal, ...(diff ? { diff } : {}) })]);
  } finally {
    signal.removeEventListener('abort', stop);
  }
}

// Core file writing logic
export async function buildProjectFromBlueprint(blueprint, outputRootDir = process.cwd(), { signal } = {}) {
  if (signal?.aborted) return cancelled();
  const projectFolderName = blueprint.projectName || 'generated-app';
  const { resolved: projectPath, error } = await resolveProjectRoot(outputRootDir, projectFolderName);
  if (error) return error;
  const plan = await planBlueprint(blueprint, projectPath, signal);
  if (plan.error) return plan.error;

  console.log(`\n Executing Tool: Building files at ${projectPath}`);
  
  const approved = await approve(`Build project structure at ${projectPath}`, signal);
  if (signal?.aborted) return cancelled();
  if (!approved) {
    return "Action refused by user.";
  }

  const results = [];
  async function ensureDirectory(target) {
    if (signal?.aborted) return;
    const created = await fs.mkdir(target, { recursive: true });
    if (created) results.push(`Created directory: ${target}`);
    if (!signal?.aborted) await verifyCreated(target, 'directory');
  }

  let current = projectPath;
  try {
    await ensureDirectory(projectPath);
    for (const { type, target, content, placeholder } of plan.entries) {
      if (signal?.aborted) return cancelled(results);
      current = target;
      if (type === 'directory') {
        await ensureDirectory(target);
        if (signal?.aborted) return cancelled(results);
        console.log(`Created Directory: ${path.relative(projectPath, target)}`);
      } else if (type === 'file') {
        await ensureDirectory(path.dirname(target));
        if (signal?.aborted) return cancelled(results);
        let existing = false;
        try {
          await fs.writeFile(target, content, { flag: placeholder ? 'wx' : 'w' });
          results.push(`Written file: ${target}`);
        } catch (error) {
          if (!placeholder || error.code !== 'EEXIST') throw error;
          existing = true;
        }
        if (signal?.aborted) return cancelled(results);
        const { size } = await verifyCreated(target, 'file');
        if (signal?.aborted) return cancelled(results);
        // Existing placeholders can contain code written by the nested tree.
        const expected = Buffer.byteLength(content);
        if (!existing && size !== expected) return `Error: expected ${expected} bytes in ${target}, found ${size}.`;
        if (!existing) console.log(`Written File: ${path.relative(projectPath, target)}`);
      }
    }
  } catch (error) {
    if (signal?.aborted) return cancelled(results);
    return `Error: could not verify ${current}: ${error.message}`;
  }
  if (signal?.aborted) return cancelled(results);

  return `Successfully generated project "${projectFolderName}" with all files and folders written to disk.`;
}

// Zod Schema representing the recursive structure matching schemas.js
// Define explicit level schemas up to depth level 3 (matches schemas.js and prevents Gemini API errors with $ref)
const FileTreeItemLevel3 = z.object({
  name: z.string().describe("Name of the file or directory"),
  type: z.enum(["directory", "file"]).describe("Type of the item"),
  code: z.string().optional().describe("Code content for files (optional)"),
});

const FileTreeItemLevel2 = z.object({
  name: z.string().describe("Name of the file or directory"),
  type: z.enum(["directory", "file"]).describe("Type of the item"),
  code: z.string().optional().describe("Code content for files (optional)"),
  contents: z.array(FileTreeItemLevel3).optional().describe("Nested files or directories (Level 3)"),
});

const FileTreeItemLevel1 = z.object({
  name: z.string().describe("Name of the file or directory"),
  type: z.enum(["directory", "file"]).describe("Type of the item"),
  code: z.string().optional().describe("Code content for files (optional)"),
  contents: z.array(FileTreeItemLevel2).optional().describe("Nested files or directories (Level 2)"),
});

// LangChain Tool Declaration for the ReAct Agent
export const buildProjectTool = tool(
  async ({ blueprint }, ctx) => {
    return await buildProjectFromBlueprint(blueprint, undefined, ctx);
  },
  {
    name: "build_project_structure",
    description: "Takes a project blueprint containing directories and files (with full code content) and creates them on the local disk.",
    schema: z.object({
      blueprint: z.object({
        projectName: z.string().describe("The root directory name for the project"),
        directories: z.array(FileTreeItemLevel1).describe("List of directories and files in the project."),
        files: z.array(z.string()).describe("An array of all files that need to be created within those directories (e.g., ['src/app.js', 'tests/app.test.js'])."),
      }),
    }),
  }
);
let currentProjectPath = process.cwd();
const readPaths = new Set();

export function resetReadPaths() {
  readPaths.clear();
}

export async function editFile({ path: filePath, old_string, new_string, replace_all = false } = {}, { signal } = {}) {
  if (signal?.aborted) return cancelled();
  if (typeof filePath !== 'string' || !filePath.trim()) return 'Error: path must be a non-empty string.';
  if (typeof old_string !== 'string' || typeof new_string !== 'string') return 'Error: old_string and new_string must be strings.';
  if (old_string === new_string) return 'Error: old_string and new_string must be different.';
  const { resolved, error } = await resolveInsideProject(filePath);
  if (error) return error;
  if (!readPaths.has(resolved)) return `Error: file "${filePath}" must be read with read_file in this session before editing.`;
  try {
    const original = await fs.readFile(resolved);
    const needle = Buffer.from(old_string, 'utf8');
    const replacement = Buffer.from(new_string, 'utf8');
    const first = original.indexOf(needle);
    if (first < 0) return `Error: old_string was not found in "${filePath}".`;
    const second = original.indexOf(needle, first + needle.length);
    if (second >= 0 && replace_all !== true) return `Error: old_string appears more than once in "${filePath}"; set replace_all to true.`;
    if (signal?.aborted) return cancelled();
    const proposed = replace_all === true ? original.toString('utf8').split(old_string).join(new_string) : original.toString('utf8').replace(old_string, new_string);
    const approved = await approve(`Edit ${filePath}`, signal, buildDiff(original.toString('utf8'), proposed));
    if (signal?.aborted) return cancelled();
    if (!approved) return 'Action refused by user.';
    let output;
    if (replace_all === true) {
      const chunks = [];
      let offset = 0;
      while (true) {
        const index = original.indexOf(needle, offset);
        if (index < 0) break;
        chunks.push(original.subarray(offset, index), replacement);
        offset = index + needle.length;
      }
      chunks.push(original.subarray(offset));
      output = Buffer.concat(chunks);
    } else {
      output = Buffer.concat([original.subarray(0, first), replacement, original.subarray(first + needle.length)]);
    }
    await fs.writeFile(resolved, output);
    const actual = await fs.readFile(resolved);
    if (!actual.equals(output)) return `Error: verification failed for ${filePath}; expected ${output.length} bytes, found ${actual.length}.`;
    return `Successfully edited ${filePath} (${actual.length} bytes).`;
  } catch (failure) {
    if (signal?.aborted) return cancelled();
    return `Error: could not edit or verify ${filePath}: ${failure.message}`;
  }
}

export async function resolveInsideProject(input, root = currentProjectPath, base = root) {
  const resolved = path.resolve(base, input);
  // path.relative uses case-insensitive comparisons on Windows and returns
  // an absolute path when the destination is on another drive.
  const relative = path.relative(root, resolved);
  const rejected = { error: `Error: path "${input}" is outside the project folder.` };
  if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    return rejected;
  }

  // Do not follow symlinks or junctions, including dangling write targets.
  let current = root;
  for (const part of relative.split(path.sep)) {
    current = path.join(current, part);
    try {
      if ((await fs.lstat(current)).isSymbolicLink()) return rejected;
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') break;
      throw error;
    }
  }
  return { resolved };
}

export async function createDirectory({ dirPath } = {}, { signal } = {}) {
  if (signal?.aborted) return cancelled();
  if (typeof dirPath !== 'string' || !dirPath.trim()) return 'Error: dirPath must be a non-empty string.';
  try {
    const { resolved, error } = await resolveInsideProject(dirPath);
    if (error) return error;
    const approved = await approve(`Create folder ${dirPath}`, signal);
    if (signal?.aborted) return cancelled();
    if (!approved) return "Action refused by user.";
    await fs.mkdir(resolved, { recursive: true });
    if (signal?.aborted) return cancelled(['Created folder ' + dirPath]);
    await verifyCreated(resolved, 'directory');
    if (signal?.aborted) return cancelled(['Created folder ' + dirPath]);
    return `Created folder ${dirPath}.`;
  } catch (error) {
    if (signal?.aborted) return cancelled();
    return `Error: could not create or verify ${dirPath}: ${error.message}`;
  }
}

// handle a new ui shape uing ink instead of static consoles
export async function writeFileContentToDisk(args, { signal } = {}) {
  if (signal?.aborted) return cancelled();
  const { filePath, code } = args ?? {};
  if (typeof filePath !== 'string' || !filePath.trim()) return 'Error: filePath must be a non-empty string.';
  if (typeof code !== 'string') return 'Error: code must be a string.';
  const { resolved: fullFilePath, error } = await resolveInsideProject(filePath);
  if (error) return error;
  try {
    let content = code;
    try {
      const original = await fs.readFile(fullFilePath, 'utf8');
      if (!original.includes('\r\n')) {
        content = code.replaceAll('\r\n', '\n');
      } else if (!/(?<!\r)\n/.test(original)) {
        content = code.replace(/(?<!\r)\n/g, '\r\n');
      }
      if (original.startsWith('\uFEFF') && !content.startsWith('\uFEFF')) {
        content = '\uFEFF' + content;
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (signal?.aborted) return cancelled();
    const expected = Buffer.byteLength(content);
    const exists = await fs.access(fullFilePath).then(() => true).catch(error => error.code === 'ENOENT' ? false : Promise.reject(error));
    let originalText = '';
    if (exists) originalText = await fs.readFile(fullFilePath, 'utf8');
    const approved = await approve(exists
      ? `Overwrite the whole file ${filePath} (${expected} bytes)`
      : `Write ${filePath} (${expected} bytes)`, signal, buildDiff(originalText, content));
    if (signal?.aborted) return cancelled();
    if (!approved) return "Action refused by user.";
    const parent = await fs.mkdir(path.dirname(fullFilePath), { recursive: true });
    if (signal?.aborted) return cancelled(parent ? [`Created directory: ${parent}`] : []);
    await fs.writeFile(fullFilePath, content, "utf-8");
    if (signal?.aborted) return cancelled(['Written file: ' + filePath]);
    const { size } = await verifyCreated(fullFilePath, 'file');
    if (signal?.aborted) return cancelled(['Written file: ' + filePath]);
    if (size !== expected) return `Error: expected ${expected} bytes in ${filePath}, found ${size}.`;
    return `Successfully wrote ${filePath} (${size} bytes).`;
  } catch (error) {
    if (signal?.aborted) return cancelled();
    return `Error: could not write or verify ${filePath}: ${error.message}`;
  }
}

async function verifyCreated(target, kind) {
  const stats = await fs.stat(target);
  if (!(kind === 'file' ? stats.isFile() : stats.isDirectory())) {
    throw new Error(`Expected a ${kind} at ${target}`);
  }
  return stats;
}
// manage files
export async function listFiles({ directory }) {
  const { resolved: targetDir, error } = await resolveInsideProject(directory || '');
  if (error) return error;
  
  async function getFiles(dir) {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    let files = [];
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        // Skip node_modules and .git
        if (entry.name !== 'node_modules' && entry.name !== '.git') {
            files = files.concat(await getFiles(fullPath));
        }
      } else {
        files.push(path.relative(currentProjectPath, fullPath));
      }
    }
    return files;
  }

  try {
    const files = await getFiles(targetDir);
    console.log(`Listed ${files.length} files in ${directory || '(root)'} recursively`);
    return files.length > 0 ? files.join('\n') : '(directory is empty)';
  } catch (error) {
    return `Error: could not read directory "${directory || '(root)'}": ${error.message}`;
  }
}
// read file content
export async function readFile(args) {
  let filePath;
  if (typeof args === 'string') {
    filePath = args;
  } else if (args && typeof args === 'object') {
    filePath = args.filePath;
  }

  if (!filePath) {
    return 'Error: filePath argument is missing';
  }
  const offset = typeof args === 'object' && args ? args.offset : undefined;
  const limit = typeof args === 'object' && args ? args.limit : undefined;
  if (offset !== undefined && (!Number.isSafeInteger(offset) || offset < 1)) return 'Error: offset must be a positive 1-based line number.';
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1)) return 'Error: limit must be a positive number of lines.';

  const { resolved: fullFilePath, error } = await resolveInsideProject(filePath);
  if (error) return error;
  try {
    const stats = await fs.stat(fullFilePath);
    if (stats.isDirectory()) {
      return `Error: file "${filePath}" is a directory. To read the contents of a folder/directory, use the 'read_folder' tool instead.`;
    }
    const content = await fs.readFile(fullFilePath, 'utf-8');
    readPaths.add(fullFilePath);
    if (offset !== undefined || limit !== undefined) {
      const lines = content.split(/\r\n|\n|\r/);
      if (/(?:\r\n|\n|\r)$/.test(content)) lines.pop();
      const start = (offset ?? 1) - 1;
      const end = Math.min(lines.length, start + (limit ?? lines.length));
      const selected = lines.slice(start, end).map((line, index) => `${start + index + 1}: ${line}`);
      const note = lines.length === 0 ? 'lines 0-0 of 0' : `lines ${selected.length ? start + 1 : Math.min(start + 1, lines.length)}-${selected.length ? end : Math.min(start, lines.length)} of ${lines.length}`;
      return `${selected.join('\n')}${selected.length ? '\n' : ''}[${note}]`;
    }
    return content;
  } catch (error) {
    return `Error: file "${filePath}" could not be read: ${error.message}`;
  }
}

function globToRegExp(pattern) {
  const normalized = pattern.replaceAll('\\', '/');
  let source = '';
  for (let i = 0; i < normalized.length; i++) {
    const char = normalized[i];
    if (char === '*' && normalized[i + 1] === '*') {
      i++;
      if (normalized[i + 1] === '/') { i++; source += '(?:.*/)?'; }
      else source += '.*';
    } else if (char === '*') source += '[^/]*';
    else if (char === '?') source += '[^/]';
    else source += char.replace(/[|\\{}()[\]^$+?.]/g, '\\$&');
  }
  return new RegExp(`^${source}$`);
}

async function collectFiles(root, current = root) {
  const entries = await fs.readdir(current, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const target = path.join(current, entry.name);
    if ((await fs.lstat(target)).isSymbolicLink()) continue;
    if (entry.isDirectory()) files.push(...await collectFiles(root, target));
    else if (entry.isFile()) files.push(target);
  }
  return files;
}

export async function searchFiles({ pattern, path: searchPath = '.', glob, ignore_case = false } = {}) {
  if (typeof pattern !== 'string' || !pattern) return 'Error: pattern must be a non-empty string.';
  let expression;
  try { expression = new RegExp(pattern, ignore_case ? 'i' : ''); }
  catch (error) { return `Error: invalid search pattern: ${error.message}`; }
  const { resolved: base, error } = await resolveInsideProject(searchPath);
  if (error) return error;
  try {
    const stats = await fs.stat(base);
    const candidates = stats.isDirectory() ? await collectFiles(currentProjectPath, base) : [base];
    const matcher = glob ? globToRegExp(glob) : null;
    const found = [];
    for (const file of candidates) {
      const relative = path.relative(currentProjectPath, file).replaceAll('\\', '/');
      const scoped = path.relative(base, file).replaceAll('\\', '/');
      if (matcher && !matcher.test(scoped)) continue;
      let bytes;
      try { bytes = await fs.readFile(file); } catch { continue; }
      if (bytes.includes(0)) continue;
      const lines = bytes.toString('utf8').split(/\r\n|\n|\r/);
      for (let index = 0; index < lines.length; index++) {
        if (expression.test(lines[index])) {
          found.push(`${relative}:${index + 1}: ${lines[index]}`);
          if (found.length > 200) break;
        }
      }
      if (found.length > 200) break;
    }
    const capped = found.length > 200;
    const results = found.slice(0, 200);
    if (!results.length) return 'No matches found.';
    return `${results.join('\n')}${capped ? '\n[Results capped at 200 matches.]' : ''}`;
  } catch (failure) {
    return `Error: could not search ${searchPath}: ${failure.message}`;
  }
}

export async function globFiles({ pattern, path: globPath = '.' } = {}) {
  if (typeof pattern !== 'string' || !pattern) return 'Error: pattern must be a non-empty string.';
  const { resolved: base, error } = await resolveInsideProject(globPath);
  if (error) return error;
  try {
    const stats = await fs.stat(base);
    if (!stats.isDirectory()) return `Error: path "${globPath}" is not a directory.`;
    const matcher = globToRegExp(pattern);
    const candidates = await collectFiles(currentProjectPath, base);
    const matches = candidates
      .filter(file => matcher.test(path.relative(base, file).replaceAll('\\', '/')))
      .map(file => path.relative(currentProjectPath, file).replaceAll('\\', '/'))
      .sort();
    const capped = matches.length > 200;
    const results = matches.slice(0, 200);
    if (!results.length) return 'No files matched.';
    return `${results.join('\n')}${capped ? '\n[Results capped at 200 files.]' : ''}`;
  } catch (failure) {
    return `Error: could not glob ${globPath}: ${failure.message}`;
  }
}

export async function readFolder(args){
  let folderPath;
  if (typeof args === 'string') {
    folderPath = args;
  } else if (args && typeof args === 'object') {
    folderPath = args.folderPath;
  }

  if (!folderPath) {
    return 'Error: folderPath argument is missing';
  }

  const { resolved: targetDir, error } = await resolveInsideProject(folderPath);
  if (error) return error;
  // console.log(chalk.yellow(`Attempting to read folder at path: ${targetDir}`));
  try {
    const entries = await fs.readdir(targetDir, { withFileTypes: true });
    const files = entries.filter(entry => !entry.isDirectory());
    return files.map(entry => entry.name);
  } catch (error) {
    return `Error: could not read folder "${folderPath}": ${error.message}`;
  }
}
// recursively list project structure
export async function listProjectStructure({ directory = '.' }) {
  const { resolved: targetDir, error } = await resolveInsideProject(directory);
  if (error) return error;
  async function getTree(currentPath) {
    const entries = await fs.readdir(currentPath, { withFileTypes: true });
    const tree = [];
    for (const entry of entries) {
      // Ignore node_modules, .git, .env
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === '.env' || entry.name === 'package-lock.json') continue;
      
      const itemPath = path.join(currentPath, entry.name);
      if (entry.isDirectory()) {
        tree.push({ name: entry.name, type: 'directory', contents: await getTree(itemPath) });
      } else {
        tree.push({ name: entry.name, type: 'file' });
      }
    }
    return tree;
  }
  return JSON.stringify(await getTree(targetDir), null, 2);
}

// handle session to save file and data
const SESSION_FILE = path.join(APP_DATA_DIR, '.session.json');

export async function saveSession(messages, currentProjectPath) {
  await fs.mkdir(APP_DATA_DIR, {recursive: true})
  const sessionData = { messages, currentProjectPath };
  const jsonString = JSON.stringify(sessionData, null, 2);
  try {
    await fs.writeFile(SESSION_FILE, jsonString, 'utf-8');
  } catch (error) {
    console.warn('Failed to save session:', error.message);
  }
}
export function getCurrentProjectPath() {
  return currentProjectPath;
}
export async function loadSession() {
  try {
    const jsonString = await fs.readFile(SESSION_FILE, 'utf-8');
    const sessionData = JSON.parse(jsonString);
    
    // Check if the loaded session belongs to the current directory
    if (sessionData.currentProjectPath === process.cwd()) {
      currentProjectPath = sessionData.currentProjectPath;
      return sessionData.messages;
    } else {
      console.log(chalk.yellow(`Session belongs to a different project. Starting fresh.`));
      return [];
    }
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.log(chalk.yellow(`Warning: could not load prior session (${error.message}). Starting fresh.`));
    }
    return [];
  }
}
// function to manage .session file
export async function archiveCurrentSession() {
    try {
        const exists = await fs.access(SESSION_FILE).then(() => true).catch(() => false);
        if (!exists) return; // nothing to archive
        await fs.mkdir(APP_DATA_DIR, { recursive: true });
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const archivePath = path.join(APP_DATA_DIR, `.session-archive-${timestamp}.json`);
        await fs.rename(SESSION_FILE, archivePath);
        console.log(chalk.gray(`Previous session archived to ${archivePath}`));
    } catch (error) {
        console.log(chalk.yellow(`Could not archive previous session: ${error.message}`));
    }
} 
export async function modifyProjectStructure({ actions }, { signal } = {}) {
  if (signal?.aborted) return cancelled();
  async function resolveAction(action) {
    const source = await resolveInsideProject(action.path);
    if (source.error) return source;
    const destination = action.type === 'rename' ? await resolveInsideProject(action.newPath) : null;
    if (destination?.error) return destination;
    return { fullPath: source.resolved, newFullPath: destination?.resolved };
  }

  for (const action of actions) {
    if (signal?.aborted) return cancelled();
    const { error } = await resolveAction(action);
    if (error) return error;
  }

  const results = [];
  for (const action of actions) {
    if (signal?.aborted) return cancelled(results);
    const actionDiff = action.type === 'create_file' ? buildDiff('', action.content || '')
      : action.type === 'delete_file' ? [{ type: 'del', text: `Delete file ${action.path}` }]
      : undefined;
    const approved = await approve(action.type === 'rename'
      ? `Rename ${action.path} -> ${action.newPath}`
      : `Modify project: ${action.type} on ${action.path}`, signal, actionDiff);
    if (signal?.aborted) return cancelled(results);
    if (!approved) {
      return [`Action refused by user: ${action.type} ${action.path}`, ...results].join('\n');
    }
    // A prior rename can move a junction into a previously safe path.
    const { fullPath, newFullPath, error } = await resolveAction(action);
    if (signal?.aborted) return cancelled(results);
    if (error) return error;
    try {
      switch (action.type) {
        case 'create_file': {
          const parent = await fs.mkdir(path.dirname(fullPath), { recursive: true });
          if (signal?.aborted) return cancelled(parent ? [...results, `Created directory: ${parent}`] : results);
          await fs.writeFile(fullPath, action.content || '', 'utf-8');
          if (signal?.aborted) return cancelled([...results, `Created file: ${action.path}`]);
          await verifyCreated(fullPath, 'file');
          results.push(`Created file: ${action.path}`);
          break;
        }
        case 'create_directory':
          await fs.mkdir(fullPath, { recursive: true });
          if (signal?.aborted) return cancelled([...results, `Created directory: ${action.path}`]);
          await verifyCreated(fullPath, 'directory');
          results.push(`Created directory: ${action.path}`);
          break;
        case 'delete_file':
          await fs.unlink(fullPath);
          results.push(`Deleted file: ${action.path}`);
          break;
        case 'delete_directory':
          await fs.rm(fullPath, { recursive: true, force: true });
          results.push(`Deleted directory: ${action.path}`);
          break;
        case 'rename':
          await fs.rename(fullPath, newFullPath);
          results.push(`Renamed: ${action.path} to ${action.newPath}`);
          break;
      }
    } catch (error) {
      results.push(`Error performing ${action.type} on ${action.path}: ${error.message}`);
    }
  }
  return signal?.aborted ? cancelled(results) : results.join('\n');
}
export async function createProjectSkeleton({ projectName, directories = [], files = [] }, outputRootDir = PROJECT_ROOT, { signal } = {}) {
  if (signal?.aborted) return cancelled();
  const projectFolderName = projectName || "generated-app";
  const { resolved: projectPath, error } = await resolveProjectRoot(outputRootDir, projectFolderName);
  if (error) return error;
  const targets = new Map([['', projectPath]]);
  for (const entry of [...directories, ...files]) {
    if (signal?.aborted) return cancelled();
    const result = await resolveInsideProject(entry, projectPath);
    if (result.error) return result.error;
    targets.set(entry, result.resolved);
  }

  // Check if it already exists
  try {
    await fs.access(projectPath);
    if (signal?.aborted) return cancelled();
    console.log(chalk.red(`\n Project directory "${projectPath}" already exists.`));
    return `Error: Project directory "${projectPath}" already exists. Please use incremental modification tools instead.`;
  } catch (error) {
    // Directory doesn't exist, proceed.
  }

  const approved = await approve(`Create project skeleton at ${projectPath}`, signal);
  if (signal?.aborted) return cancelled();
  if (!approved) {
    return "Action refused by user.";
  }

  console.log(`\n Creating skeleton at ${projectPath}`);
  const results = [];
  const errors = [];
  for (const dir of ['', ...directories]) {
    if (signal?.aborted) return cancelled(results);
    const target = targets.get(dir);
    try {
      await fs.mkdir(target, { recursive: true });
      results.push(`Created directory: ${target}`);
      if (signal?.aborted) return cancelled(results);
      await verifyCreated(target, 'directory');
      if (dir) console.log(`Created Directory: ${dir}`);
    } catch (error) {
      if (signal?.aborted) return cancelled(results);
      errors.push(`Error creating directory ${target}: ${error.message}`);
      if (!dir) return errors.join('\n');
    }
  }

  for (const file of files) {
    if (signal?.aborted) return cancelled(results);
    const fullFilePath = targets.get(file);
    try {
      const parent = await fs.mkdir(path.dirname(fullFilePath), { recursive: true });
      if (parent) results.push(`Created directory: ${parent}`);
      if (signal?.aborted) return cancelled(results);
      await fs.writeFile(fullFilePath, "", "utf-8");
      results.push(`Created file: ${file}`);
      if (signal?.aborted) return cancelled(results);
      await verifyCreated(fullFilePath, 'file');
      console.log(`Created Empty File: ${file}`);
    } catch (error) {
      errors.push(`Error creating file ${file}: ${error.message}`);
    }
  }
  if (signal?.aborted) return cancelled(results);
  if (errors.length) return errors.join('\n');

  // Remember the root so write_file_content can find it later.
  currentProjectPath = projectPath;

  return `Skeleton created for "${projectFolderName}". Now call create file content once for EACH file listed above to fill in real code.`;
}
