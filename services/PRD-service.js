import chalk from 'chalk';
import { createChatCompletionWithFallback } from './aiClient.js';
import { extractUserStoriesTool } from '../ai/schemas.js';
import { readRequirementsFile } from '../helper/readRequirementsFile.js';
import { resolveInsideProject } from './file-executer.js';
async function getFlagValue(flagName){
    const index = process.argv.indexOf(flagName);
    if(index === -1){
        return null
    }
    return process.argv[index + 1];
}
export async function loadPRDFromArgs(){
    const prdPath = await getFlagValue('--prd');
    if(!prdPath){
        console.log(chalk.red('No PRD file provided.'));
        return null;
    }
    try {
        const { resolved, error } = await resolveInsideProject(prdPath);
        if (error) {
            console.log(chalk.red(error));
            return null;
        }
        return await readRequirementsFile(resolved);
    } catch (error) {
        console.log(chalk.red(`Error loading PRD file`));
        return null;
    }
}

export async function extractUserStories(prdContent, { signal } = {}){
    signal?.throwIfAborted();
    const messages = [
    {
        role: 'user',
        content:
            `Analyze this PRD and extract every distinct user story or feature as a SEPARATE item.\n\n` +
            `RULES:\n` +
            `1. Each story's "title" must be a short, specific, human-readable name of the actual feature ` +
            `(e.g. "User login with email/password", "Export report as CSV") — NEVER generic labels like ` +
            `"User Story 1" or "Feature A".\n` +
            `2. Each "description" must describe what THAT SPECIFIC feature does — never restate the document's ` +
            `own table of contents, section headers, or high-level summary of what the whole PRD "contains".\n` +
            `3. If the PRD lists things like "APIs, database schemas, security, analytics" as a general overview ` +
            `section, do NOT treat that sentence itself as a user story — look for the ACTUAL distinct features ` +
            `described elsewhere in the document that those categories refer to.\n` +
            `4. Be thorough — don't merge unrelated features into one story, and don't invent stories not actually ` +
            `described in the text.\n\n"""\n${prdContent}\n"""`,
    },
];
    const response = await createChatCompletionWithFallback({
        messages,
        signal,
        tools: [extractUserStoriesTool],
        tool_choice: 'required',
    });
    signal?.throwIfAborted();
    const toolCalls = response.choices[0].message.tool_calls;
    if (!Array.isArray(toolCalls) || toolCalls.length === 0) {
        console.log(chalk.red('Model did not return structured user stories.'));
        return null;
    }
    const argumentsJson = toolCalls[0].function.arguments;
    const { stories } = JSON.parse(argumentsJson);
    if (!stories || stories.length === 0) {
        console.log(chalk.red('No user stories found.'));
        return null;
    }
    return stories;
}
export async function extractStoriesFromFile({ filePath }, ctx = {}) {
    ctx.signal?.throwIfAborted();
    const { resolved, error } = await resolveInsideProject(filePath);
    if (error) return error;
    const content = await readRequirementsFile(resolved);

    if (!content) {
        return `Error: could not read file "${filePath}".`;
    }

    const stories = await extractUserStories(content, ctx);

    if (!stories || stories.length === 0) {
        return `No distinct user stories could be extracted from "${filePath}".`;
    }

    return stories
        .map((s, i) => `${i + 1}. ${s.title}\n   ${s.description}`)
        .join('\n\n');
}
