import { readFile, writeFileContentToDisk, listFiles, readFolder } from './file-executer.js';
import { createChatCompletionWithFallback } from './aiClient.js';
import { getCurrentProjectPath } from './file-executer.js';
import { getComponent } from '../helper/brain.js';
import chalk from 'chalk';
import path from 'path';
import fs from 'fs/promises';

const STANDARD_DIR = 'dga-standard';
const GUIDE_FILE = `${STANDARD_DIR}/DGA-GUIDE.md`;
const TOKENS_FILE = `${STANDARD_DIR}/dga-tokens.css`;

// Tag-focused, per your decision — button/input/textarea, not a broad scan.
const TAG_PATTERNS = {
    button: /<button\b[^>]*>[\s\S]*?<\/button>/gi,
    input: /<input\b[^>]*\/?>/gi,
    textarea: /<textarea\b[^>]*>[\s\S]*?<\/textarea>/gi,
};

function extractTaggedFragments(htmlContent) {
    const fragments = [];
    for (const [tag, pattern] of Object.entries(TAG_PATTERNS)) {
        let match;
        while ((match = pattern.exec(htmlContent)) !== null) {
            fragments.push({ tag, original: match[0] });
        }
    }
    return fragments;
}

// Robust JSON extraction — strips markdown fences and grabs everything
// between the first and last brace, so minor formatting noise from the
// model doesn't break JSON.parse.
function extractJson(rawText) {
    let cleaned = rawText.replace(/```json/g, '').replace(/```/g, '').trim();
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace === -1 || lastBrace === -1 || firstBrace >= lastBrace) {
        throw new Error('No valid JSON object found in model response.');
    }
    return JSON.parse(cleaned.substring(firstBrace, lastBrace + 1));
}

// An in-memory cache to store component specifications
const specCache = new Map(); // tag (lower-case) -> spec content

// Finds the MOST SPECIFIC spec available for a given tag: a per-component
// entry in COMPONENT_MAPPING.json, if one was cached; otherwise falls
// back to the full combined guide.
async function getSpecForTag(tag, fallbackGuideContent) {
    const lowerTag = tag.toLowerCase();

    // 1. Check if the spec is already cached in memory
    if (specCache.has(lowerTag)) {
        return specCache.get(lowerTag);
    }

    // 2. Check the "Brain" for the spec
    const singularTag = lowerTag.replace(/s$/, '');
    const brainSpec = await getComponent(singularTag);
    if (brainSpec && brainSpec.rawMarkdown) {
        specCache.set(lowerTag, brainSpec.rawMarkdown);
        return brainSpec.rawMarkdown;
    }

    // Fall back to guide and cache it
    specCache.set(lowerTag, fallbackGuideContent);
    return fallbackGuideContent;
}

const CANCELLED = 'Cancelled by user.';

export async function applyDgaStandard(ctx = {}) {
    const { signal } = ctx;
    if (signal?.aborted) return CANCELLED;
    const guideContent = await readFile({ filePath: GUIDE_FILE });
    if (signal?.aborted) return CANCELLED;
    if (guideContent.startsWith('Error:')) {
        return `Error: could not read ${GUIDE_FILE}. Have you cached a DGA design yet with cacheDgaDesign? (${guideContent})`;
    }

    const tokensContent = await readFile({ filePath: TOKENS_FILE });
    if (signal?.aborted) return CANCELLED;
    const tokensAvailable = !tokensContent.startsWith('Error:');

    const allFilesRaw = await readFolder({ folderPath: './' });
    if (signal?.aborted) return CANCELLED;
    if (typeof allFilesRaw === 'string' && allFilesRaw.startsWith('Error:')) return allFilesRaw;
    const files = Array.isArray(allFilesRaw) ? allFilesRaw : allFilesRaw.split('\n');
    const targetFiles = files.filter((f) => f.endsWith('.html'));

    if (targetFiles.length === 0) {
        return 'No .html files found in the project root to check against the DGA standard.';
    }

    const report = [];

    for (const file of targetFiles) {
        console.log(chalk.blue(`Analyzing ${file}...`));
        let fileContent = await readFile({ filePath: file });
        if (signal?.aborted) return CANCELLED;
        if (fileContent.startsWith('Error:')) return fileContent;
        const fragments = extractTaggedFragments(fileContent);
        let fileWasModified = false;

        for (const { tag, original } of fragments) {
            const relevantSpec = await getSpecForTag(tag, guideContent);
            if (signal?.aborted) return CANCELLED;

            const prompt =
                `Analyze this <${tag}> element against the DGA Design System specification below.\n\n` +
                `Here are the DGA Design Tokens (Use these for colors, spacing, etc. — PRIORITIZE USING THESE over hardcoded values):\n${tokensContent}\n\n` +
                `Relevant Component Specification (Note: This is a RAW DESIGN TOOL NODE TREE. Extract layout/color properties from here and map them to standard CSS/HTML):\n${relevantSpec}\n\n` +
                `Element to analyze (<${tag}>):\n${original}\n\n` +
                `Does this element comply with the DGA Design System for a <${tag}>? \n` +
                `YOU MUST IMPLEMENT ALL INTERACTION STATES: Default, Hovered, Focused, Pressed, and Disabled.\n` +
                `For each state, you MUST explicitly provide the CSS styling:\n` +
                `- Default: Base class styles.\n` +
                `- Hovered: Use ':hover' pseudo-class or equivalent class.\n` +
                `- Focused: Use ':focus' pseudo-class.\n` +
                `- Pressed: Use ':active' pseudo-class.\n` +
                `- Disabled: Use ':disabled' pseudo-class or class.\n` +
                `Ensure the fixed markup includes all necessary CSS classes or inline styles to enforce these states according to the provided spec.\n` +
                `Return ONLY raw JSON, no markdown, in this exact shape: {"needsChanges": boolean, "discrepancies": string, "fixedMarkup": string}. ` +
                `"fixedMarkup" must be the COMPLETE corrected <${tag}> element (including all necessary CSS styles/classes for all states), ready to directly replace the original.`;

            try {
                const completion = await createChatCompletionWithFallback({
                    messages: [{ role: 'user', content: prompt }],
                    tools: [],
                    signal,
                });
                if (signal?.aborted) return CANCELLED;
                const analysis = extractJson(completion.choices[0].message.content);

                if (analysis.needsChanges && analysis.fixedMarkup) {
                    fileContent = fileContent.replace(original, analysis.fixedMarkup);
                    fileWasModified = true;
                    report.push({ file, tag, discrepancies: analysis.discrepancies });
                }
            } catch (error) {
                if (signal?.aborted || error.name === "AbortError") return CANCELLED;
                return `Error: failed to analyze <${tag}> in ${file}: ${error.message ?? error}`;
            }
        }

        if (fileWasModified) {
            if (signal?.aborted) return CANCELLED;
            const result = await writeFileContentToDisk({ filePath: file, code: fileContent }, { signal });
            if (signal?.aborted || result.startsWith('Cancelled by user')) return CANCELLED;
            if (result.startsWith('Action refused by user') || result.startsWith('Error:')) return result;
            console.log(chalk.green(`  Updated ${file} to match DGA standard.`));
        }
    }

    if (report.length === 0) {
        return 'Analysis complete. No changes needed — everything already matches the DGA standard.';
    }
    return `Applied ${report.length} fix(es) across your HTML files:\n` +
        report.map((r) => `- ${r.file} <${r.tag}>: ${r.discrepancies}`).join('\n');
}
