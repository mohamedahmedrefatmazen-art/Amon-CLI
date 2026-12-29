import { getConfig } from './config-service.js';
import { openrouter_model_list } from './aiClient.js';

// Online search through OpenRouter's web plugin, using the existing OpenRouter key
// (owner decision: Gemini's Google Search is not included in the free Gemini plan).
// Each search costs a small amount of OpenRouter credit.
const TIMEOUT_MS = 30_000;
const MODELS_TO_TRY = 2;

function redact(text, key) {
    return String(text).split(key).join('[redacted]')
        .replace(/(bearer\s+|(?:api[_-]?key|key|token)=)[^\s&]+/gi, '$1[redacted]');
}

export async function webSearch({ query, max_results = 5 } = {}, { signal } = {}) {
    const key = getConfig().openRouterApiKey || process.env.OPENROUTER_API_KEY;
    if (!key) return 'Error: web_search needs an OpenRouter key. Add it with amon key setup.';

    const limit = Math.max(1, Math.min(8, Number(max_results) || 5));
    console.log(`Searching online: ${query}`);
    let lastFailure = 'unknown error';
    for (const model of openrouter_model_list.slice(0, MODELS_TO_TRY)) {
        const timeout = AbortSignal.timeout(TIMEOUT_MS);
        const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
        try {
            const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
                method: 'POST',
                headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
                body: JSON.stringify({
                    model,
                    messages: [{ role: 'user', content: `${query} Answer briefly with facts and dates.` }],
                    plugins: [{ id: 'web', max_results: limit }],
                    max_tokens: 500,
                }),
                signal: combined,
            });
            if (response.status === 401 || response.status === 403) {
                return `Error: web search failed: the OpenRouter key was rejected (${response.status}).`;
            }
            if (!response.ok) {
                lastFailure = `${response.status} (${model})`;
                continue;
            }
            const data = await response.json();
            const message = data.choices?.[0]?.message ?? {};
            const summary = String(message.content ?? '').trim();
            const seen = new Set();
            const sources = [];
            for (const note of message.annotations ?? []) {
                const cite = note?.type === 'url_citation' ? note.url_citation : null;
                if (!cite?.url || seen.has(cite.url)) continue;
                seen.add(cite.url);
                sources.push(`- ${cite.title || cite.url} ${cite.url}`);
                if (sources.length >= limit) break;
            }
            return `${summary || 'No answer text returned.'}\n\nSources:\n${sources.length ? sources.join('\n') : 'No web sources returned.'}`;
        } catch (error) {
            // Esc stops the search; it is not a reason to try the next model.
            if (signal?.aborted) return 'Web search cancelled by user.';
            lastFailure = `${error?.name === 'TimeoutError' ? 'timeout' : redact(error?.message || error, key)} (${model})`;
        }
    }
    return `Error: web search failed: ${redact(lastFailure, key)}`;
}
