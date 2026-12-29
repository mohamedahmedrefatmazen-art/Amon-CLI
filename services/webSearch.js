import { getConfig } from './config-service.js';
import { gemini_model_list } from './aiClient.js';

const TIMEOUT_MS = 30_000;

function redact(text, key) {
    return String(text).split(key).join('[redacted]')
        .replace(/(bearer\s+|(?:api[_-]?key|key|token)=)[^\s&]+/gi, '$1[redacted]');
}

export async function webSearch({ query, max_results = 5 } = {}, { signal } = {}) {
    const key = getConfig().geminiApiKey || process.env.GEMINI_API_KEY;
    if (!key) return 'Error: web_search needs a Gemini key. Add it with amon key setup.';

    console.log(`Searching online: ${query}`);
    let lastFailure = 'unknown error';
    for (const model of gemini_model_list) {
        const controller = new AbortController();
        const timeout = AbortSignal.timeout(TIMEOUT_MS);
        const combined = signal ? AbortSignal.any([signal, controller.signal, timeout]) : AbortSignal.any([controller.signal, timeout]);
        try {
            const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
                method: 'POST',
                headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
                body: JSON.stringify({
                    contents: [{ role: 'user', parts: [{ text: `${query} Answer briefly with facts and dates.` }] }],
                    tools: [{ google_search: {} }],
                }),
                signal: combined,
            });
            if (!response.ok) {
                lastFailure = `${response.status} (${model})`;
                continue;
            }
            const data = await response.json();
            const candidate = data.candidates?.[0];
            const summary = (candidate?.content?.parts ?? []).map(part => part.text).filter(Boolean).join('\n').trim();
            const seen = new Set();
            const sources = [];
            for (const chunk of candidate?.groundingMetadata?.groundingChunks ?? []) {
                const web = chunk.web;
                if (!web?.uri || seen.has(web.uri)) continue;
                seen.add(web.uri);
                sources.push(`- ${web.title || web.uri} ${web.uri}`);
                if (sources.length >= Math.max(1, Math.min(8, Number(max_results) || 5))) break;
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
