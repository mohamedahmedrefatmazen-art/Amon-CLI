import fs from 'node:fs/promises';
import path from 'node:path';
import { getCurrentProjectPath } from './file-executer.js';
import { executeCommand } from './commandExecutor.js';

const MAX_OUTPUT_LINES = 200;
const SCRIPT_NAME = /^[a-zA-Z0-9:_-]+$/;
const NO_TEST_SCRIPT = /^echo\s+["']Error:\s*no test specified["']\s*&&\s*exit\s+1$/i;

function tail(text) {
    const lines = String(text).split(/\r?\n/);
    return lines.length > MAX_OUTPUT_LINES
        ? `[Output tail, last ${MAX_OUTPUT_LINES} lines]\n${lines.slice(-MAX_OUTPUT_LINES).join('\n')}`
        : text;
}

export async function runTests({ script = 'test' } = {}) {
    if (typeof script !== 'string' || !SCRIPT_NAME.test(script)) {
        return { exitCode: 1, output: 'Error: script must be a valid npm script name.' };
    }

    let packageJson;
    try {
        packageJson = JSON.parse(await fs.readFile(path.join(getCurrentProjectPath(), 'package.json'), 'utf8'));
    } catch (error) {
        return { exitCode: 1, output: error.code === 'ENOENT'
            ? 'Error: package.json was not found in the project root.'
            : `Error: could not read package.json: ${error.message}` };
    }

    const commandScript = packageJson.scripts?.[script];
    if (typeof commandScript !== 'string' || !commandScript.trim() || NO_TEST_SCRIPT.test(commandScript.trim())) {
        return { exitCode: 1, output: `Error: npm script "${script}" was not found or is the default no-test placeholder.` };
    }

    const command = script === 'test' ? 'npm test' : `npm run ${script}`;
    const result = await executeCommand({ command, cwd: '.' });
    const succeeded = result.startsWith('Command executed successfully:');
    return { exitCode: succeeded ? 0 : 1, output: tail(result) };
}
