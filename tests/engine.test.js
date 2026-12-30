// Mock the model (including intent and summary), retrieval, memory and session I/O.
// Substitute a registry spy for disk writes while keeping the real write schema.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { modifyProjectStructureTool, writeFileContent } from '../ai/schemas.js';
import { createMockProvider, textReply, toolCallReply } from './helpers/mockProvider.js';

let provider;
const getConfig = mock.fn(() => ({}));
mock.module('../services/config-service.js', { namedExports: { getConfig } });
mock.module('../services/modelSelector.js', { namedExports: { getAvailableModels: () => ({ gemini: ['gemini-test'] }) } });
const saveSession = mock.fn();
const loadSession = mock.fn(async () => []);
const write = mock.fn(() => 'written');
const webSearch = mock.fn(() => 'Search summary\n\nSources:\n- Alpha https://a.test\n- Beta https://b.test');
const getToolDefinitions = mock.fn(() => [writeFileContent]);
class AllModelsFailedError extends Error {}
const beginTask = mock.fn();
const endTask = mock.fn();
mock.module('../services/aiClient.js', {
    namedExports: { AllModelsFailedError, beginTask, endTask, createChatCompletionWithFallback: request => provider(request) },
});
mock.module('../kernel/registry.js', {
    namedExports: {
        getTools: () => ({ write_file_content: write, modify_project_structure: write, external: write, web_search: webSearch }),
        getToolDefinitions,
        drainRegistryWarnings: () => [],
    },
});
mock.module('../services/file-executer.js', {
    namedExports: { loadSession, saveSession, getCurrentProjectPath: () => 'mock' },
});
const retrieveContext = mock.fn(() => [{ source: 'guide', chunk: 'Use tokens' }]);
mock.module('../kernel/retriever.js', { namedExports: { retrieveContext } });
mock.module('../kernel/memory.js', {
    namedExports: { MemoryManager: class {
        getContextPrompt() { return ''; }
        updateProjectSummary() {}
    } },
});
const { AmonKernel } = await import('../kernel/engine.js');

test('system prompt includes the available Amon model list', async () => {
    const kernel = new AmonKernel();
    const prompt = await kernel.getSystemPrompt();
    assert.match(prompt, /Amon models currently available.*gemini: gemini-test/);
});

test('abort stops a pending model request and saves valid history', { timeout: 1500 }, async () => {
    const controller = new AbortController();
    const started = Promise.withResolvers();
    const pending = Promise.withResolvers();
    const model = createMockProvider([toolCallReply('external', {}), pending.promise]);
    provider = request => {
        const response = model(request);
        if (model.calls.length === 2) {
            request.signal.addEventListener('abort', () => pending.reject(request.signal.reason), { once: true });
            started.resolve();
        }
        return response;
    };
    saveSession.mock.resetCalls();
    const run = new AmonKernel().run('Try', { signal: controller.signal });
    await started.promise;
    const start = performance.now();
    controller.abort();
    assert.equal(await run, 'Stopped.');
    assert.ok(performance.now() - start < 500);
    assert.equal(model.calls.length, 2);
    assert.equal(saveSession.mock.callCount(), 1);
    const [history] = saveSession.mock.calls[0].arguments;
    assert.deepEqual(history.map(m => m.role), ['system', 'user', 'assistant', 'tool']);
    assert.equal(history.at(-1).tool_call_id, history.at(-2).tool_calls[0].id);
});

test('abort before execution cancels every tool in the batch', async () => {
    const controller = new AbortController();
    const reply = toolCallReply('external', {}, 'a');
    reply.choices[0].message.tool_calls.push(...toolCallReply('external', {}, 'b').choices[0].message.tool_calls);
    const model = createMockProvider([reply]);
    provider = async request => {
        const response = await model(request);
        controller.abort();
        return response;
    };
    write.mock.resetCalls();
    saveSession.mock.resetCalls();
    assert.equal(await new AmonKernel().run('Try', { signal: controller.signal }), 'Stopped.');
    assert.equal(write.mock.callCount(), 0);
    assert.equal(model.calls.length, 1);
    const [history] = saveSession.mock.calls[0].arguments;
    assert.deepEqual(history.slice(-2), ['a', 'b'].map(tool_call_id => ({
        role: 'tool', tool_call_id, content: 'Cancelled by user',
    })));
});

test('reports model exhaustion and saves a complete tool exchange', async () => {
    const first = createMockProvider([toolCallReply('external', {}, 'abc')]);
    provider = async request => {
        if (!first.calls.length) return first(request);
        throw new AllModelsFailedError('All models failed. Last error: 429 quota exceeded');
    };
    for (const fn of [beginTask, endTask, saveSession]) fn.mock.resetCalls();
    assert.match(await new AmonKernel().run('Try'), /^Error: .*429 quota exceeded/);
    for (const fn of [beginTask, endTask, saveSession]) assert.equal(fn.mock.callCount(), 1);
    const [messages] = saveSession.mock.calls[0].arguments;
    assert.deepEqual(messages.map(m => m.role), ['system', 'user', 'assistant', 'tool']);
    assert.equal(messages.at(-1).tool_call_id, messages.at(-2).tool_calls[0].id);
});

test('carries a model warning from a tool step into the final answer', async () => {
    provider = createMockProvider([
        { ...toolCallReply('external', {}), _amonModelWarning: 'Model changed' },
        textReply('Done'), textReply('{}'),
    ]);
    const kernel = new AmonKernel();
    assert.equal(await kernel.run('Try'), 'Warning: Model changed\nDone');
    assert.equal(kernel.messages.at(-1).content, 'Done');
});

test('carries provider fallback warnings into the final answer', async () => {
    provider = async request => {
        request.onWarning('Provider failed, trying another model');
        return textReply('Done');
    };
    assert.equal(await new AmonKernel().run('Try'), 'Warning: Provider failed, trying another model\nDone');
});

test('reports a project memory write failure through the final answer', async () => {
    provider = createMockProvider([
        toolCallReply('write_file_content', { filePath: 'x.txt', code: '' }),
        textReply('Done'),
        textReply('{}'),
    ]);
    const kernel = new AmonKernel();
    kernel.memory.updateProjectSummary = () => 'Error writing summary: disk full';
    assert.equal(await kernel.run('Write a file'), 'Warning: Error writing summary: disk full\nDone');
});

test('restores saved history only on the first run', async () => {
    loadSession.mock.resetCalls();
    const previous = { role: 'user', content: 'Earlier' };
    loadSession.mock.mockImplementationOnce(async () => [{ role: 'system', content: '' }, previous]);
    provider = createMockProvider([textReply('Done'), textReply('Done')]);
    const kernel = new AmonKernel();
    await kernel.run('Continue');
    assert.deepEqual(provider.calls[0].messages.slice(1), [previous, { role: 'user', content: 'Continue' }]);
    await kernel.run('Again');
    assert.equal(loadSession.mock.callCount(), 1);
    assert.deepEqual(loadSession.mock.calls[0].arguments, []);
});

test('starts with the system message when no session matches', async () => {
    provider = createMockProvider([textReply('Done')]);
    await new AmonKernel().run('Hello');
    const { messages } = provider.calls[0];
    assert.equal(messages[0].role, 'system');
    assert.deepEqual(messages.slice(1), [{ role: 'user', content: 'Hello' }]);
});

test('preserves caller-provided history instead of restoring a session', async t => {
    loadSession.mock.resetCalls();
    loadSession.mock.mockImplementation(async () => [{ role: 'system', content: 'Saved' }]);
    t.after(() => loadSession.mock.restore());
    provider = createMockProvider([textReply('Done')]);
    const kernel = new AmonKernel();
    const previous = { role: 'user', content: 'Explicit' };
    kernel.messages = [{ role: 'system', content: '' }, previous];
    await kernel.run('Continue');
    assert.deepEqual(provider.calls[0].messages[1], previous);
    assert.equal(loadSession.mock.callCount(), 0);
});

for (const [prompt, detected, expected] of [
    ['how are you', null, 0],
    ['Apply the DGA design system to the login page', null, 1],
    ['Apply DGA', 'core, project', 0],
    ['Style the login page', 'dga', 1],
]) {
    test(`RAG calls for "${prompt}" with ${detected ?? 'default'} modes: ${expected}`, async () => {
        retrieveContext.mock.resetCalls();
        if (detected) getConfig.mock.mockImplementationOnce(() => ({ legacyKernelCalls: true }));
        provider = createMockProvider(detected ? [textReply(detected), textReply('Done')] : [textReply('Done')]);
        await new AmonKernel().run(prompt);
        assert.equal(retrieveContext.mock.callCount(), expected);
        const system = provider.calls.at(-1).messages[0].content;
        if (expected) assert.match(system, /\[LONG-TERM KNOWLEDGE RETRIEVED:\nSource: guide\nContent: Use tokens/);
        else assert.doesNotMatch(system, /\[LONG-TERM KNOWLEDGE RETRIEVED/);
    });
}

test('stops after three model steps and saves all tool results', async () => {
    const kernel = new AmonKernel({ maxSteps: 3 });
    const ids = ['a', 'b', 'c'];
    provider = createMockProvider(ids.map(id => toolCallReply('external', {}, id)));
    saveSession.mock.resetCalls();
    const result = await kernel.run('Keep going');
    assert.equal(provider.calls.length, 3);
    assert.equal(result, 'Stopped after 3 steps without finishing. Tell me how to continue.');
    assert.equal(saveSession.mock.callCount(), 1);
    const [messages] = saveSession.mock.calls[0].arguments;
    assert.deepEqual(messages.filter(m => m.role === 'tool'), ids.map(tool_call_id =>
        ({ role: 'tool', tool_call_id, content: 'written' })));
    assert.deepEqual(messages.at(-1), { role: 'assistant', content: result });
});

test('a refusal skips remaining calls and ends the turn without another model request', async () => {
    write.mock.resetCalls();
    write.mock.mockImplementationOnce(() => 'Action refused by user.');
    saveSession.mock.resetCalls();
    const reply = toolCallReply('write_file_content', { filePath: 'a.js', code: '' }, 'a');
    reply.choices[0].message.tool_calls.push(...toolCallReply('external', {}, 'b').choices[0].message.tool_calls);
    provider = createMockProvider([reply]);

    const events = [];
    const result = await new AmonKernel().run('Write a file', { onTool: event => events.push(event) });
    assert.equal(result, 'Okay, I did not run write_file_content. Tell me what you want to do instead.');
    assert.equal(provider.calls.length, 1);
    assert.equal(write.mock.callCount(), 1);
    assert.deepEqual(events.map(event => event.status), ['running', 'refused']);
    assert.equal(saveSession.mock.callCount(), 1);
    const [messages] = saveSession.mock.calls[0].arguments;
    assert.deepEqual(messages.slice(-3), [
        { role: 'tool', tool_call_id: 'a', content: 'Action refused by user.' },
        { role: 'tool', tool_call_id: 'b', content: 'Skipped: a previous action was refused' },
        { role: 'assistant', content: result },
    ]);
});

test('executes a no-argument tool with empty or omitted arguments', async () => {
    for (const raw of ['', '  \n', null, undefined]) {
        write.mock.resetCalls();
        const reply = toolCallReply('external', {});
        reply.choices[0].message.tool_calls[0].function.arguments = raw;
        provider = createMockProvider([reply, textReply('Done')]);
        assert.equal(await new AmonKernel().run('Run external'), 'Done');
        assert.equal(write.mock.callCount(), 1);
        assert.deepEqual(write.mock.calls[0].arguments, [{}, { signal: undefined }]);
    }
});

async function runCall(args, extra = [], name = 'write_file_content') {
    if (name === 'modify_project_structure') {
        getToolDefinitions.mock.mockImplementationOnce(() => [modifyProjectStructureTool]);
    }
    write.mock.resetCalls();
    provider = createMockProvider([
        toolCallReply(name, args), textReply('Done'), ...extra,
    ]);
    assert.equal(await new AmonKernel().run('Write a file'), 'Done');
    assert.equal(provider.calls.length, 2 + extra.length);
    const result = provider.calls[1].messages.at(-1);
    assert.equal(result.role, 'tool');
    assert.equal(result.tool_call_id, 'call_1');
    return result.content;
}

for (const [args, reason] of [
    [{ filePath: 'a.js' }, "missing required 'code'"],
    [{ code: 'x' }, "missing required 'filePath'"],
    [{ filePath: 'a.js', code: 42 }, "expected 'code' to be string, got number"],
]) {
    test(`rejects invalid write arguments: ${reason}`, async () => {
        assert.equal(await runCall(args), `Error: invalid arguments for write_file_content: ${reason}`);
        assert.equal(write.mock.callCount(), 0);
    });
}

for (const [actions, reason] of [
    [[{ type: 'unknown', path: 'a' }], 'actions[0].type must be one of create_file, create_directory, delete_file, delete_directory, rename'],
    [[{ type: 'create_file' }], "missing required 'actions[0].path'"],
    [[{ type: 'create_file', path: 'a' }, 42], "expected 'actions[1]' to be object, got number"],
]) {
    test(`rejects invalid structure arguments: ${reason}`, async () => {
        assert.equal(await runCall({ actions }, [], 'modify_project_structure'),
            `Error: invalid arguments for modify_project_structure: ${reason}`);
        assert.equal(write.mock.callCount(), 0);
    });
}

test('executes a valid nested structure call', async () => {
    const args = { actions: [{ type: 'create_file', path: 'a', content: 'hello' }] };
    assert.equal(await runCall(args, [textReply('{}')], 'modify_project_structure'), 'written');
    assert.equal(write.mock.callCount(), 1);
});

test('returns one tool error for malformed JSON and continues the session', async () => {
    write.mock.resetCalls();
    const reply = toolCallReply('write_file_content', {});
    reply.choices[0].message.tool_calls[0].function.arguments = '{not json';
    provider = createMockProvider([reply, textReply('Done')]);

    const events = [];
    assert.equal(await new AmonKernel().run('Write a file', { onTool: event => events.push(event) }), 'Done');
    assert.deepEqual(events.map(event => event.status), ['error']);
    assert.deepEqual(events[0], {
        id: 'call_1', name: 'write_file_content', args: {}, status: 'error',
        result: 'Error: tool arguments are not valid JSON',
    });
    const results = provider.calls.at(-1).messages.filter(message => message.role === 'tool');
    assert.equal(results.length, 1);
    assert.equal(results[0].tool_call_id, 'call_1');
    assert.match(results[0].content, /^Error: tool arguments are not valid JSON: .+/);
    assert.equal(write.mock.callCount(), 0);
});

test('executes a valid write including empty code', async () => {
    const args = { filePath: 'a.js', code: '' };
    assert.equal(await runCall(args, [textReply('{}')]), 'written');
    assert.equal(write.mock.callCount(), 1);
    assert.deepEqual(write.mock.calls[0].arguments, [args, { signal: undefined }]);
});

test('emits running and done tool activity around a successful call', async () => {
    provider = createMockProvider([toolCallReply('external', { value: 1 }), textReply('Done')]);
    const events = [];
    await new AmonKernel().run('Run external', { onTool: event => events.push(event) });
    assert.deepEqual(events.map(({ id, name, status }) => ({ id, name, status })), [
        { id: 'call_1', name: 'external', status: 'running' },
        { id: 'call_1', name: 'external', status: 'done' },
    ]);
    assert.deepEqual(events[0].args, { value: 1 });
});

test('a normal tool turn writes nothing to console.log', async t => {
    const log = mock.method(console, 'log');
    t.after(() => log.mock.restore());
    provider = createMockProvider([toolCallReply('external', { value: 1 }), textReply('Done')]);
    await new AmonKernel().run('Run external');
    assert.equal(log.mock.callCount(), 0);
});

test('allows an external tool without a schema', async () => {
    assert.equal(await runCall({}, [], 'external'), 'written');
    assert.equal(write.mock.callCount(), 1);
});

for (const legacy of [false, true]) {
    test(legacy ? 'legacy calls detect intent and summarize each write' : 'default calls summarize both writes after the final reply', async () => {
        if (legacy) getConfig.mock.mockImplementationOnce(() => ({ legacyKernelCalls: true }));
        const kernel = new AmonKernel();
        kernel.setModes(['core']);
        const [a, b] = ['a.js', 'b.js'].map(filePath =>
            toolCallReply('write_file_content', { filePath, code: '' }, filePath));
        provider = createMockProvider(legacy
            ? [textReply('project'), a, textReply('{}'), b, textReply('{}'), textReply('Done')]
            : [a, b, textReply('Done'), textReply('{}')]);

        assert.equal(await kernel.run('Write two files'), 'Done');
        assert.deepEqual(kernel.activeModes, legacy ? ['core', 'project'] : ['core']);
        assert.deepEqual(provider.calls.map(call => call.tools.length),
            legacy ? [0, 1, 0, 1, 0, 1] : [1, 1, 1, 0]);
        const prompts = provider.calls.map(call => call.messages[0].content);
        if (legacy) assert.match(prompts[0], /Analyze the prompt/);
        assert.match(prompts[legacy ? 2 : 3], /a\.js/);
        assert.match(prompts[legacy ? 4 : 3], /b\.js/);
    });
}

for (const stage of ['tool', 'retrieval']) {
    test('abort during slow ' + stage, { timeout: 1500 }, async () => {
        const controller = new AbortController();
        const started = Promise.withResolvers();
        const slow = stage === 'tool' ? write : retrieveContext;
        slow.mock.mockImplementationOnce(() => {
            started.resolve();
            return new Promise(() => {});
        });
        const reply = toolCallReply('external', {}, 'first');
        reply.choices[0].message.tool_calls.push(...toolCallReply('external', {}, 'next').choices[0].message.tool_calls);
        provider = createMockProvider([reply]);
        const kernel = new AmonKernel();
        const events = [];
        const run = kernel.run(stage === 'tool' ? 'Try' : 'DGA', { signal: controller.signal, onTool: event => events.push(event) });
        await started.promise;
        const start = performance.now();
        controller.abort();
        assert.equal(await run, 'Stopped.');
        assert.ok(performance.now() - start < 500);
        if (stage === 'tool') {
            assert.deepEqual(events.map(event => event.status), ['running', 'cancelled']);
            assert.equal(write.mock.calls.at(-1).arguments[1].signal, controller.signal);
            assert.deepEqual(kernel.messages.slice(-2), ['first', 'next'].map(tool_call_id => ({
                role: 'tool', tool_call_id, content: 'Cancelled by user',
            })));
        } else {
            assert.equal(provider.calls.length, 0);
        }
    });
}

test('summary model warning reaches the final answer', async () => {
    provider = createMockProvider([
        toolCallReply('write_file_content', { filePath: 'a.js', code: '' }),
        textReply('Done'), { ...textReply('{}'), _amonModelWarning: 'Model changed' },
    ]);
    assert.equal(await new AmonKernel().run('Write'), 'Warning: Model changed\nDone');
});

test('appends sources from web_search and streams the appended block', async () => {
    provider = createMockProvider([toolCallReply('web_search', { query: 'facts' }), textReply('Here is the answer.')]);
    const chunks = [];
    assert.equal(await new AmonKernel().run('Search', { onText: text => chunks.push(text) }),
        'Here is the answer.\n\nSources:\n- Alpha https://a.test\n- Beta https://b.test');
    assert.equal(chunks.at(-1), '\n\nSources:\n- Alpha https://a.test\n- Beta https://b.test');
});

test('does not append URLs already present in the answer', async () => {
    provider = createMockProvider([toolCallReply('web_search', {}), textReply('Links: https://a.test and https://b.test')]);
    assert.equal(await new AmonKernel().run('Search'), 'Links: https://a.test and https://b.test');
});

test('deduplicates sources by URL across searches', async () => {
    let searches = 0;
    webSearch.mock.mockImplementation(() => searches++ === 0
        ? 'First\n\nSources:\n- Alpha https://a.test\n- Beta https://b.test'
        : 'Second\n\nSources:\n- Alpha again https://a.test\n- Gamma https://c.test');
    provider = createMockProvider([
        toolCallReply('web_search', {}, 'search1'), toolCallReply('web_search', {}, 'search2'), textReply('Answer'),
    ]);
    assert.equal(await new AmonKernel().run('Search'),
        'Answer\n\nSources:\n- Alpha https://a.test\n- Beta https://b.test\n- Gamma https://c.test');
});

test('ignores search errors and empty source results', async () => {
    for (const result of ['Error: web search failed', 'Summary\n\nSources:\nNo web sources returned.']) {
        webSearch.mock.mockImplementationOnce(() => result);
        provider = createMockProvider([toolCallReply('web_search', {}), textReply('Answer')]);
        assert.equal(await new AmonKernel().run('Search'), 'Answer');
    }
});
