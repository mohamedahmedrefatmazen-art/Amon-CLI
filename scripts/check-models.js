export function classifyModels(ourList, providerIds) {
    const available = new Set(providerIds);
    const ours = new Set(ourList);
    return {
        alive: ourList.filter(id => available.has(id)),
        gone: ourList.filter(id => !available.has(id)),
        candidates: [...available].filter(id => !ours.has(id)),
    };
}

async function request(url, headers, body) {
    const response = await fetch(url, {
        method: body ? 'POST' : 'GET',
        headers, body: JSON.stringify(body),
        redirect: 'error', signal: AbortSignal.timeout(20_000),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data || data.error) {
        // Never echo provider messages, which can include credentials.
        const reason = /decommissioned|not found|does not support tools/i.exec(data?.error?.message)?.[0];
        const status = response.ok ? data?.error?.code : response.status;
        throw new Error([status, reason].filter(Boolean).join(' '));
    }
    return data;
}

function failure(error) {
    if (error.name === 'TimeoutError') return 'timeout';
    return /^\d{3}( decommissioned| not found| does not support tools)?$/i.test(error.message)
        ? error.message : 'request error';
}

async function listModels(name, base, headers) {
    const models = [];
    let url = base + '/models';
    do {
        const page = await request(url, headers);
        models.push(...(page.models ?? page.data));
        url = null;
        if (name === 'Gemini' && page.nextPageToken)
            url = base + '/models?pageToken=' + encodeURIComponent(page.nextPageToken);
        if (name === 'Anthropic' && page.has_more)
            url = base + '/models?after_id=' + encodeURIComponent(page.last_id);
    } while (url);
    return models.map(m => ({ ...m, id: m.id ?? m.name.replace(/^models\//, '') }));
}

function ping(name, base, headers, model) {
    const text = 'Reply OK';
    const messages = [{ role: 'user', content: text }];
    const parameters = { type: 'object', properties: { city: { type: 'string' } } };
    const tool = { name: 'weather', description: 'Get city weather' };
    const fn = { ...tool, parameters };
    if (name === 'Gemini') {
        return request(base + '/models/' + encodeURIComponent(model) + ':generateContent', headers, {
            contents: [{ role: 'user', parts: [{ text }] }],
            tools: [{ functionDeclarations: [fn] }],
            generationConfig: { maxOutputTokens: 16 },
        });
    }
    if (name === 'Anthropic') {
        return request(base + '/messages', headers, {
            model, messages, max_tokens: 16, tools: [{ ...tool, input_schema: parameters }],
        });
    }
    return request(base + '/chat/completions', headers, {
        model, messages, max_tokens: 16, tools: [{ type: 'function', function: fn }],
    });
}

async function check([name, base, key, ours]) {
    if (!key) return name + ': skipped (no key)';
    const headers = { 'Content-Type': 'application/json' };
    if (name === 'Gemini') headers['x-goog-api-key'] = key;
    else if (name === 'Anthropic') {
        headers['x-api-key'] = key;
        headers['anthropic-version'] = '2023-06-01';
    } else headers.Authorization = 'Bearer ' + key;

    const lines = [name];
    try {
        const models = await listModels(name, base, headers);
        const ids = models.map(m => m.id);
        const { gone, candidates } = classifyModels(ours, ids);
        for (const id of ours) {
            if (gone.includes(id)) {
                lines.push(id + ' GONE');
                continue;
            }
            try {
                await ping(name, base, headers, id);
                lines.push(id + ' ALIVE');
            } catch (error) {
                lines.push(id + ' FAILS ' + failure(error));
            }
        }
        if (process.argv.includes('--candidates')) {
            const chat = models.filter(m => candidates.includes(m.id)
                && (name !== 'OpenRouter' || m.supported_parameters?.includes('tools'))
                && (name !== 'Gemini' || m.supportedGenerationMethods?.includes('generateContent'))
                && !/embed|audio|tts|whisper|moderation|guard|image|video|rerank|transcrib|speech|robotics|research|banana|lyria/i.test(m.id));
            lines.push('Candidates: ' + chat.map(m => m.id).join(', '));
        }
    } catch (error) {
        lines.push('list request failed: ' + failure(error));
    }
    return lines.join('\n').replaceAll(key, '[redacted]');
}

async function main() {
    const ai = await import('../services/aiClient.js');
    ai.rl.close();
    const { getConfig } = await import('../services/config-service.js');
    const c = getConfig();
    const env = process.env;
    const providers = [
        ['Groq', 'https://api.groq.com/openai/v1', c.groqApiKey || env.GROQ_API_KEY, ai.model_list],
        ['OpenRouter', 'https://openrouter.ai/api/v1', c.openRouterApiKey || env.OPENROUTER_API_KEY, ai.openrouter_model_list],
        ['Anthropic', 'https://api.anthropic.com/v1', c.anthropicApiKey || env.ANTHROPIC_API_KEY, ai.claude_model_list],
        ['Gemini', 'https://generativelanguage.googleapis.com/v1beta', c.geminiApiKey || env.GEMINI_API_KEY, ai.gemini_model_list],
        ['DeepSeek', 'https://api.deepseek.com', c.deepSeekApiKey || env.DEEPSEEK_API_KEY, ai.deepseek_model_list],
        ['Kimi', 'https://api.moonshot.cn/v1', c.kimiApiKey || env.KIMI_API_KEY, ai.kimi_model_list],
    ];
    console.log((await Promise.all(providers.map(check))).join('\n'));
}

if (import.meta.main) await main().catch(() => console.log('Unable to load provider configuration'));
