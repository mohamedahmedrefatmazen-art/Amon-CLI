import * as schemas from '../ai/schemas.js';
import { createDirectory, createProjectSkeleton, listFiles, listProjectStructure, writeFileContentToDisk, editFile, readFile, readFolder, searchFiles, globFiles, modifyProjectStructure } from '../services/file-executer.js';
import { executeCommand } from '../services/commandExecutor.js';
import { gitStatus, gitDiff, gitCommit } from '../services/git-tools.js';
import { runTests } from '../services/test-runner.js';
import { readFigmaDesign } from '../services/figmaClient.js';
import { applyDgaStandard } from '../services/dgaApply.js';
import { generateDgaComponent } from './dgaGenerator.js';
import { DgaEngine } from '../services/dga-engine.js';
const dgaEngine = new DgaEngine();

import { extractStoriesFromFile } from '../services/PRD-service.js';
import { LoadNCRfile } from '../services/NCR-service.js';
import { proposePlan } from '../helper/planTools.js';
import { getConfig } from '../services/config-service.js';
import { getDisabledProviders } from '../services/aiClient.js';
import { connectToMcpServer } from '../services/mcpClient.js';
import { webSearch } from '../services/webSearch.js';

const TOOL_DEFINITIONS_BY_NAME = new Map(
    Object.values(schemas).flat().map(definition => [definition.function.name, definition])
);

// MCP Integration
let mcpCallTools = null;
let mcpToolDefinitions = [];
const registryWarnings = [];

export function drainRegistryWarnings() {
    return registryWarnings.splice(0);
}

async function initMcp() {
    const cliConfig = getConfig();
    const githubToken = process.env.GITHUB_MCP_TOKEN || cliConfig.githubMcpToken;
    if (githubToken) {
        try {
            const github = await connectToMcpServer('https://api.githubcopilot.com/mcp/', githubToken);
            mcpToolDefinitions = github.tools;
            mcpCallTools = github.callTool;
        } catch (error) {
            registryWarnings.push(`Could not connect to GitHub MCP: ${error.message}`);
        }
    }
}

// Initial connection
initMcp();

// Define tool sets by context
const toolSets = {
    core: {
        read_file: (args, ctx) => readFile(args, ctx),
        search: (args, ctx) => searchFiles(args, ctx),
        glob: (args, ctx) => globFiles(args, ctx),
        list_files: (args, ctx) => listFiles(args, ctx),
        list_project_structure: (args, ctx) => listProjectStructure(args, ctx),
        execute_terminal_command: (args, ctx) => executeCommand(args, ctx),
        git_status: gitStatus,
        git_diff: gitDiff,
        run_tests: runTests,
        read_folder: (args, ctx) => readFolder({ folderPath: args.folderPath }, ctx),
        list_folder: (args, ctx) => readFolder({ folderPath: args.folderPath }, ctx),
        web_search: webSearch,
    },
    project: {
        create_directory: createDirectory,
        generate_project_structure: (args, ctx) => createProjectSkeleton(args, undefined, ctx),
        write_file_content: (args, ctx) => writeFileContentToDisk(args, ctx),
        edit_file: (args, ctx) => editFile(args, ctx),
        git_commit: gitCommit,
        modify_project_structure: (args, ctx) => modifyProjectStructure(args, ctx),
    },
    figma: {
        read_figma_design: (args, ctx) => {
            const config = getConfig();
            const token = process.env.FIGMA_ACCESS_TOKEN || config.figmaAccessToken;
            return readFigmaDesign(args.figmaUrl, token, ctx);
        },
    },
    dga: {
        apply_dga_standard: (_args, ctx) => applyDgaStandard(ctx),
        generate_dga_component: (args, ctx) => generateDgaComponent(args, ctx),
        apply_dga_skill: async (args, ctx) => {
            const verified = await dgaEngine.verifyLibraryInstallation(ctx);
            if (!verified) return "Error: DGA library not found. Please install the library first.";
            return await dgaEngine.compare(args.figmaAnalysis, args.projectType, ctx);
        }
    },
    planning: {
        propose_plan: (args, ctx) => proposePlan(args, ctx),
    },
    misc: {
        extract_user_stories_from_file: (args, ctx) => extractStoriesFromFile(args, ctx),
        load_ncr_file: (args, ctx) => LoadNCRfile(args, ctx),
    }
};

export function getTools(modes = ['core', 'project', 'figma', 'dga', 'planning', 'misc']) {
    const tools = {};
    const config = getConfig();
    const openRouterAvailable = Boolean(config.openRouterApiKey || process.env.OPENROUTER_API_KEY) &&
        !getDisabledProviders(config).has('openrouter');
    modes.forEach(mode => {
        if (toolSets[mode]) {
            const entries = Object.entries(toolSets[mode]).filter(([name]) => name !== 'web_search' || openRouterAvailable);
            Object.assign(tools, Object.fromEntries(entries));
        }
    });

    // Add MCP tools to the result if requested and initialized
    if (modes.includes('core') && mcpCallTools) {
        for (const toolDef of mcpToolDefinitions) {
            tools[toolDef.function.name] = (args, ctx) => mcpCallTools(toolDef.function.name, args, ctx);
        }
    }
    return tools;
}

export function getToolDefinitions(modes = ['core', 'project', 'figma', 'dga', 'planning', 'misc']) {
    const definitions = new Map(TOOL_DEFINITIONS_BY_NAME);
    if (modes.includes('core') && mcpCallTools) {
        for (const definition of mcpToolDefinitions) {
            definitions.set(definition.function.name, definition);
        }
    }

    return Object.keys(getTools(modes)).map(name => {
        const definition = definitions.get(name);
        if (!definition) throw new Error(`Missing tool schema for ${name}`);
        return definition;
    });
}
