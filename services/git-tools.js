import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { getCurrentProjectPath } from './file-executer.js';
import { requestApproval } from './approvalGate.js';

const execFileAsync = promisify(execFile);
const MAX_DIFF_LINES = 2000;

async function runGit(args) {
    const cwd = getCurrentProjectPath();
    try {
        const { stdout } = await execFileAsync('git', args, {
            cwd,
            windowsHide: true,
            maxBuffer: 16 * 1024 * 1024,
            env: { ...process.env, GIT_PAGER: 'cat', GIT_TERMINAL_PROMPT: '0' },
        });
        return { output: stdout, error: null };
    } catch (error) {
        if (error.code === 'ENOENT') return { output: '', error: 'Error: git is not installed or is not available on PATH.' };
        const detail = String(error.stderr || error.message || '').trim();
        if (error.code === 128 && /not a git repository/i.test(detail)) {
            return { output: '', error: `Error: ${cwd} is not a Git repository.` };
        }
        return { output: '', error: `Error: git ${args[0]} failed${detail ? `: ${detail}` : '.'}` };
    }
}

function formatDiff(output) {
    const lines = output.split(/\r?\n/);
    if (lines.length <= MAX_DIFF_LINES) return output;
    return `${lines.slice(0, MAX_DIFF_LINES).join('\n')}\n[Diff capped at ${MAX_DIFF_LINES} lines.]`;
}

function pathspecs(path, file) {
    return [path, file].filter(value => value !== undefined && value !== null && value !== '')
        .map(value => String(value));
}

export async function gitStatus({ path } = {}) {
    const args = ['status', '--short', '--branch'];
    const files = pathspecs(path);
    if (files.length) args.push('--', ...files);
    const result = await runGit(args);
    return result.error ?? result.output.trimEnd();
}

export async function gitDiff({ path, staged = false, file } = {}) {
    const args = ['diff'];
    if (staged) args.push('--cached');
    const files = pathspecs(path, file);
    if (files.length) args.push('--', ...files);
    const result = await runGit(args);
    return result.error ?? formatDiff(result.output.trimEnd());
}

export async function gitCommit({ message, files } = {}) {
    if (typeof message !== 'string' || !message.trim()) return 'Error: commit message must be a non-empty string.';
    if (files !== undefined && (!Array.isArray(files) || files.some(file => typeof file !== 'string' || !file.trim()))) {
        return 'Error: files must be an array of non-empty paths.';
    }

    const fileList = files === undefined ? 'Already staged files' : files.length ? files.join(', ') : '(none)';
    const approved = await requestApproval(`Create Git commit\nMessage: ${message}\nFiles: ${fileList}`);
    if (!approved) return 'Action refused by user.';

    if (files !== undefined) {
        if (!files.length) return 'Error: provide at least one file to stage.';
        const add = await runGit(['add', '--', ...files]);
        if (add.error) return add.error;
    }

    const commit = await runGit(['commit', '-m', message]);
    if (commit.error) return commit.error;
    const head = await runGit(['rev-parse', 'HEAD']);
    if (head.error) return head.error;
    return `Created commit ${head.output.trim()}.`;
}
