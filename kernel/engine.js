import { getTools, getToolDefinitions, drainRegistryWarnings } from './registry.js';
import { AllModelsFailedError, beginTask, createChatCompletionWithFallback, endTask } from '../services/aiClient.js';
import { SYSTEM_INSTRUCTION, composeSystemPrompt } from '../ai/prompts.js';
import { saveSession, loadSession, getCurrentProjectPath } from '../services/file-executer.js';
import { MemoryManager } from './memory.js';
import { getConfig } from '../services/config-service.js';
import { getAvailableModels } from '../services/modelSelector.js';
import { resetTaskApproval } from '../services/approvalGate.js';

const RAG_KEYWORDS = /\bdga\b|design system|design tokens|figma/i;

export function needsRag(prompt, modes, legacyKernelCalls = false) {
    return modes.includes('dga') && (legacyKernelCalls || RAG_KEYWORDS.test(prompt));
}

function argumentError(value, schema, path = '') {
    if (!schema) return;
    const actual = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
    const type = path ? schema.type : 'object';
    if (['string', 'number', 'boolean', 'array', 'object'].includes(type) && actual !== type) {
        return path ? `expected '${path}' to be ${type}, got ${actual}` : 'expected an object';
    }
    if (schema.enum && !schema.enum.includes(value)) {
        return `${path} must be one of ${schema.enum.join(', ')}`;
    }
    if (actual === 'array' && schema.items) {
        for (const [index, item] of value.entries()) {
            const error = argumentError(item, schema.items, `${path}[${index}]`);
            if (error) return error;
        }
    }
    if (actual !== 'object') return;
    const prefix = path ? `${path}.` : '';
    for (const key of schema.required ?? []) {
        if (!Object.hasOwn(value, key)) return `missing required '${prefix}${key}'`;
    }
    for (const [key, property] of Object.entries(schema.properties ?? {})) {
        if (!Object.hasOwn(value, key)) continue;
        const error = argumentError(value[key], property, prefix + key);
        if (error) return error;
    }
}

function isAbort(error, signal) {
    return signal?.aborted || error?.name === 'AbortError' || error?.name === 'APIUserAbortError';
}

async function withCancellation(signal, start) {
    if (!signal) return start();
    signal.throwIfAborted();
    const cancelled = Promise.withResolvers();
    const abort = () => cancelled.reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    try {
        return await Promise.race([start(), cancelled.promise]);
    } finally {
        signal.removeEventListener('abort', abort);
    }
}

export class AmonKernel {
    #initialMessages = [{ role: 'system', content: SYSTEM_INSTRUCTION }];
    #initialization;

    constructor({ maxSteps = 25 } = {}) {
        this.maxSteps = maxSteps;
        this.messages = this.#initialMessages;
        this.setModes(['core', 'project', 'figma', 'dga', 'planning', 'misc']);
        this.memory = new MemoryManager();
    }

    async initializeMessages() {
        if (this.messages !== this.#initialMessages || this.messages.length !== 1) return;
        try {
            const saved = await loadSession();
            if (saved?.length && this.messages === this.#initialMessages && this.messages.length === 1) {
                this.messages = saved;
            }
        } catch {}
    }

    setModes(modes) {
        this.configuredModes = modes;
        this.activeModes = modes;
    }

    async getSystemPrompt() {
        const context = await this.memory.getContextPrompt();
        const available = getAvailableModels();
        const modelLines = Object.entries(available).flatMap(([provider, models]) => models.map(model => `${provider}: ${model}`));
        const modelInfo = `Amon models currently available (providers with a configured key and enabled): ${modelLines.length ? modelLines.join(', ') : 'none'}.`;
        return `${composeSystemPrompt(this.activeModes)}\n\n${modelInfo}\n\n${context}`;
    }

    async detectIntent(userPrompt, signal, warnings = []) {
        const classificationPrompt = `Analyze the prompt: "${userPrompt}"
        Return ONLY a comma-separated list of these tags: core, project, figma, dga, planning, misc.
        Example: core, project`;

        try {
            signal?.throwIfAborted();
            const response = await createChatCompletionWithFallback({
                signal,
                messages: [{ role: 'user', content: classificationPrompt }],
                tools: [],
                onWarning: warning => warnings.push('Warning: ' + warning),
            });

            let tags = [];
            if (response && response.choices && response.choices[0]) {
                tags = response.choices[0].message.content.split(',').map(t => t.trim().toLowerCase());
            }

            // Only include 'core' and 'project' as baseline.
            const allowedTags = ['core', 'project', 'figma', 'dga', 'planning', 'misc'];
            const detectedTags = tags.filter(t => allowedTags.includes(t));
            const validatedModes = [...new Set(['core', 'project', ...detectedTags])];
            
            return validatedModes;
        } catch (e) {
            if (isAbort(e, signal)) throw e;
            warnings.push('Warning: Intent detection failed, falling back to all modes.');
            return ['core', 'project', 'figma', 'dga', 'planning', 'misc'];
        }
    }

    async run(userPrompt, { signal, onText, onTool } = {}) {
        const pending = new Set();
        const activeTools = new Map();
        resetTaskApproval();
        beginTask();
        try {
            return await this.#runTask(userPrompt, signal, pending, onText, event => {
                if (event.status === 'running') activeTools.set(event.id, event.name);
                else activeTools.delete(event.id);
                onTool?.(event);
            });
        } catch (error) {
            if (isAbort(error, signal)) {
                for (const [id, name] of activeTools) onTool?.({ id, name, status: 'cancelled', result: 'Cancelled by user' });
                for (const id of pending) {
                    this.messages.push({ role: 'tool', tool_call_id: id, content: 'Cancelled by user' });
                }
                await saveSession(this.messages, getCurrentProjectPath());
                return 'Stopped.';
            }
            if (!(error instanceof AllModelsFailedError)) throw error;
            await saveSession(this.messages, getCurrentProjectPath());
            return 'Error: ' + error.message;
        } finally {
            resetTaskApproval();
            endTask();
        }
    }

    async #runTask(userPrompt, signal, pending, onText, onTool) {
        this.#initialization ??= this.initializeMessages();
        await this.#initialization;
        signal?.throwIfAborted();
        const { maxSteps } = this;
        if (!Number.isSafeInteger(maxSteps) || maxSteps < 1) {
            throw new RangeError('maxSteps must be a positive safe integer');
        }
        const { legacyKernelCalls } = getConfig();
        const warnings = [];
        if (legacyKernelCalls) {
            this.activeModes = await this.detectIntent(userPrompt, signal, warnings);
        } else {
            this.activeModes = this.configuredModes;
        }
        const actions = [];
        const searchSources = [];
        const finish = async content => {
            warnings.push(...drainRegistryWarnings().map(warning => 'Warning: ' + warning));
            if (actions.length) {
                await this.updateSummary(`Based on the actions this turn: ${JSON.stringify(actions)}`, signal, warnings);
            }
            const answer = warnings.length ? [...warnings, content].join('\n') : content;
            if (answer === 'Stopped.' || /^Error:/i.test(answer) || !searchSources.length) return answer;
            const missing = [];
            const seen = new Set();
            for (const line of searchSources) {
                const url = line.match(/\S+$/)?.[0];
                if (!url || seen.has(url)) continue;
                seen.add(url);
                if (!answer.includes(url)) {
                    missing.push(line);
                    if (missing.length >= 8) break;
                }
            }
            if (!missing.length) return answer;
            const block = `\n\nSources:\n${missing.join('\n')}`;
            onText?.(block);
            return answer + block;
        };

        let systemPrompt = await this.getSystemPrompt();
        if (needsRag(userPrompt, this.activeModes, legacyKernelCalls)) {
            const { retrieveContext } = await import('./retriever.js');
            const ragContext = await withCancellation(signal, () => retrieveContext(userPrompt, 10, { signal }));
            const ragContent = ragContext.map(item => `Source: ${item.source}\nContent: ${item.chunk}`).join('\n\n---\n\n');
            systemPrompt += `\n\n[LONG-TERM KNOWLEDGE RETRIEVED:\n${ragContent}\n]`;
        }
        this.messages[0].content = systemPrompt;

        this.messages.push({ role: 'user', content: userPrompt });

        for (let step = 0; step < maxSteps; step++) {
            const toolsMap = getTools(this.activeModes);

            const tools = getToolDefinitions(this.activeModes);

            signal?.throwIfAborted();
            const response = await createChatCompletionWithFallback({
                signal,
                messages: this.messages,
                tools: tools,
                onText,
                onWarning: warning => warnings.push('Warning: ' + warning),
            });

            if (!response?.choices?.[0]?.message?.tool_calls?.length) signal?.throwIfAborted();
            if (response?._amonModelWarning) warnings.push('Warning: ' + response._amonModelWarning);
            if (!response || !response.choices || response.choices.length === 0) {
                return finish("The AI returned an empty response. Please try again.");
            }

            const message = response.choices[0].message;
            this.messages.push(message);

            if (message.tool_calls && message.tool_calls.length > 0) {
                onText?.(null);
                for (const call of message.tool_calls) pending.add(call.id);
                let refusedTool;
                for (const toolCall of message.tool_calls) {
                    signal?.throwIfAborted();
                    if (refusedTool) {
                        this.messages.push({
                            role: 'tool',
                            tool_call_id: toolCall.id,
                            content: 'Skipped: a previous action was refused'
                        });
                        pending.delete(toolCall.id);
                        continue;
                    }
                    const toolName = toolCall.function.name;
                    let toolArgs;
                    const emit = event => { try { onTool?.(event); } catch {} };
                    try {
                        toolArgs = JSON.parse(toolCall.function.arguments?.trim() || '{}');
                    } catch (error) {
                        this.messages.push({
                            role: 'tool',
                            tool_call_id: toolCall.id,
                            content: `Error: tool arguments are not valid JSON: ${error.message}`
                        });
                        pending.delete(toolCall.id);
                        emit({ id: toolCall.id, name: toolName, args: {}, status: 'error', result: `Error: tool arguments are not valid JSON` });
                        continue;
                    }
                    emit({ id: toolCall.id, name: toolName, args: toolArgs, status: 'running' });
                    const toolFunc = toolsMap[toolName];
                    const schema = tools.find(tool => tool.function.name === toolName)?.function.parameters;
                    const invalid = argumentError(toolArgs, schema);

                    let result;
                    if (invalid) {
                        result = `Error: invalid arguments for ${toolName}: ${invalid}`;
                    } else if (toolFunc) {
                        try {
                            signal?.throwIfAborted();
                            const toolContext = { signal };
                            if (['read_figma_design', 'apply_dga_standard'].includes(toolName)) {
                                toolContext.onWarning = warning => warnings.push('Warning: ' + warning);
                            }
                            result = await withCancellation(signal, () => toolFunc(toolArgs, toolContext));
                            signal?.throwIfAborted();
                            if (typeof result === 'string' && result.startsWith('Action refused by user')) {
                                refusedTool = toolName;
                            } else if (['write_file_content', 'edit_file', 'modify_project_structure', 'execute_terminal_command'].includes(toolName)) {
                                if (legacyKernelCalls) {
                                    await this.updateSummaryAfterAction(toolName, toolArgs, result, signal, warnings);
                                } else {
                                    actions.push({ toolName, args: toolArgs, result });
                                }
                            }
                        } catch (error) {
                            if (isAbort(error, signal)) throw error;
                            result = `Error executing tool ${toolName}: ${error.message}`;
                        }
                    } else {
                        result = `Error: Tool ${toolName} not found.`;
                    }

                    const status = typeof result === 'string' && result.startsWith('Action refused by user') ? 'refused' : typeof result === 'string' && result.startsWith('Error') ? 'error' : 'done';
                    emit({ id: toolCall.id, name: toolName, args: toolArgs, status, result });

                    this.messages.push({
                        role: 'tool',
                        tool_call_id: toolCall.id,
                        content: typeof result === 'string' ? result : JSON.stringify(result)
                    });
                    if (toolName === 'web_search' && typeof result === 'string') {
                        const sources = result.match(/(?:^|\n)Sources:\n((?:- .+(?:\n|$))+)/)?.[1];
                        if (sources) searchSources.push(...sources.trimEnd().split('\n'));
                    }
                    pending.delete(toolCall.id);
                }
                if (refusedTool) {
                    const content = `Okay, I did not run ${refusedTool}. Tell me what you want to do instead.`;
                    this.messages.push({ role: 'assistant', content });
                    await saveSession(this.messages, getCurrentProjectPath());
                    return finish(content);
                }
                continue;
            } else {
                await saveSession(this.messages, getCurrentProjectPath());
                return finish(message.content);
            }
        }

        const content = `Stopped after ${maxSteps} ${maxSteps === 1 ? 'step' : 'steps'} without finishing. Tell me how to continue.`;
        this.messages.push({ role: 'assistant', content });
        await saveSession(this.messages, getCurrentProjectPath());
        return finish(content);
    }

    async updateSummaryAfterAction(toolName, args, result, signal, warnings) {
        return this.updateSummary(`Based on the action ${toolName} with arguments ${JSON.stringify(args)} and result ${JSON.stringify(result)}`, signal, warnings);
    }

    async updateSummary(context, signal, warnings) {
        const summaryPrompt = `${context}, update the project summary.
        Return ONLY a JSON object with these fields: currentFocus (string), keyDecisions (array of strings), recentChanges (array of strings).`;

        try {
            signal?.throwIfAborted();
            const response = await createChatCompletionWithFallback({
                signal,
                messages: [{ role: 'user', content: summaryPrompt }],
                tools: [],
                onWarning: warning => warnings?.push('Warning: ' + warning),
            });
            signal?.throwIfAborted();
            if (response?._amonModelWarning) warnings?.push('Warning: ' + response._amonModelWarning);
            const newSummary = JSON.parse(response.choices[0].message.content.replace(/```json/g, '').replace(/```/g, '').trim());
            const memoryError = await this.memory.updateProjectSummary(newSummary);
            if (typeof memoryError === 'string' && memoryError.startsWith('Error writing summary:')) {
                warnings?.push('Warning: ' + memoryError);
            }
        } catch (e) {
            if (isAbort(e, signal)) throw e;
            warnings?.push('Warning: Failed to update project memory: ' + e.message);
        }
    }
}
