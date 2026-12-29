import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, mock, test } from 'node:test';

const originalDir = process.cwd();
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'amon-git-tools-'));
let approved = false;
const approvalRequests = [];
mock.module('../services/approvalGate.js', { exports: {
    requestApproval: async description => {
        approvalRequests.push(description);
        return approved;
    },
} });

process.chdir(root);
execFileSync('git', ['init', '-q'], { cwd: root });
execFileSync('git', ['config', 'user.name', 'Amon Test'], { cwd: root });
execFileSync('git', ['config', 'user.email', 'amon-test@example.invalid'], { cwd: root });
fs.writeFileSync(path.join(root, 'tracked.txt'), 'original\n');
execFileSync('git', ['add', '--', 'tracked.txt'], { cwd: root });
execFileSync('git', ['commit', '-q', '-m', 'initial'], { cwd: root });

const { gitStatus, gitDiff, gitCommit } = await import('../services/git-tools.js');
after(() => {
    process.chdir(originalDir);
    fs.rmSync(root, { recursive: true, force: true });
});

test('status and diff show project changes and support path filters', async () => {
    fs.writeFileSync(path.join(root, 'tracked.txt'), 'changed\n');
    fs.writeFileSync(path.join(root, 'untracked.txt'), 'new\n');
    const status = await gitStatus();
    assert.match(status, /tracked\.txt/);
    assert.match(status, /untracked\.txt/);
    assert.match(await gitStatus({ path: 'tracked.txt' }), /tracked\.txt/);
    const diff = await gitDiff({ file: 'tracked.txt' });
    assert.match(diff, /-original/);
    assert.match(diff, /\+changed/);
    assert.equal(await gitDiff({ file: 'untracked.txt' }), '');
});

test('diff is capped at 2000 lines', async () => {
    fs.writeFileSync(path.join(root, 'tracked.txt'), Array.from({ length: 2300 }, (_, i) => `line-${i}`).join('\n'));
    const diff = await gitDiff({ file: 'tracked.txt' });
    assert.match(diff, /\[Diff capped at 2000 lines\.\]$/);
    assert.ok(diff.split('\n').length <= 2001);
});

test('refused approval leaves files unstaged and does not commit', async () => {
    const file = path.join(root, 'refused.txt');
    fs.writeFileSync(file, 'refused\n');
    approved = false;
    const before = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
    assert.equal(await gitCommit({ message: 'refused', files: ['refused.txt'] }), 'Action refused by user.');
    assert.match(approvalRequests.at(-1), /refused[\s\S]*refused\.txt/);
    assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(), before);
    assert.equal(execFileSync('git', ['diff', '--cached', '--name-only'], { cwd: root, encoding: 'utf8' }).trim(), '');
});

test('approved commit stages only listed paths and returns verified HEAD hash', async () => {
    fs.writeFileSync(path.join(root, 'tracked.txt'), 'commit this\n');
    fs.writeFileSync(path.join(root, 'leave.txt'), 'leave unstaged\n');
    approved = true;
    const result = await gitCommit({ message: 'commit selected file', files: ['tracked.txt'] });
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
    assert.equal(result, `Created commit ${head}.`);
    assert.equal(execFileSync('git', ['show', '--pretty=format:', '--name-only', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(), 'tracked.txt');
    assert.match(await gitStatus(), /leave\.txt/);
});

test('commit without files commits only the existing index', async () => {
    fs.writeFileSync(path.join(root, 'tracked.txt'), 'staged only\n');
    execFileSync('git', ['add', '--', 'tracked.txt'], { cwd: root });
    approved = true;
    const result = await gitCommit({ message: 'commit staged change' });
    assert.match(result, /^Created commit [0-9a-f]+\.$/);
});
