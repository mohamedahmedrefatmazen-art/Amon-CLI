import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, mock, test } from 'node:test';

const originalDir = process.cwd();
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'amon-test-runner-'));
let approved = true;
const approvalRequests = [];
mock.module('../services/approvalGate.js', { exports: {
    requestApproval: async (description, options) => {
        approvalRequests.push({ description, options });
        return approved;
    },
} });

process.chdir(root);
fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({
    name: 'amon-run-tests-fixture',
    version: '1.0.0',
    scripts: { test: 'node -e "console.log(\'test-output\')"', check: 'node -e "console.log(\'custom-output\')"' },
}));

const { runTests } = await import('../services/test-runner.js');
after(() => {
    process.chdir(originalDir);
    fs.rmSync(root, { recursive: true, force: true });
});

test('runs the package test script through commandExecutor and returns its tail', async () => {
    approved = true;
    const result = await runTests();
    assert.equal(result.exitCode, 0);
    assert.match(result.output, /test-output/);
    assert.match(approvalRequests.at(-1).description, /npm test/);
});

test('runs a named npm script and applies the output line cap', async () => {
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({
        scripts: { check: 'node -e "for(let i=0;i<250;i++) console.log(i)"' },
    }));
    const result = await runTests({ script: 'check' });
    assert.equal(result.exitCode, 0);
    assert.match(result.output, /Output tail, last 200 lines/);
    assert.match(result.output, /249/);
});

test('errors when the test script is missing or the npm placeholder', async () => {
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1' } }));
    assert.match((await runTests()).output, /no-test placeholder/);
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: {} }));
    assert.match((await runTests()).output, /not found/);
});

test('approval refusal does not start the test command', async () => {
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: { test: 'node -e "process.exit(7)"' } }));
    approved = false;
    const result = await runTests();
    assert.equal(result.exitCode, 1);
    assert.match(result.output, /Action refused by user/);
    assert.match(approvalRequests.at(-1).description, /npm test/);
});
