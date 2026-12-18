import { createProjectSkeleton, listFiles, listProjectStructure, writeFileContentToDisk, readFile, readFolder, modifyProjectStructure } from '../services/file-executer.js';
import { executeCommand } from '../services/commandExecutor.js';
import { readFigmaDesign } from '../services/figmaClient.js';
import { applyDgaStandard } from '../services/dgaApply.js';
import { generateDgaComponent } from './dgaGenerator.js';
import { DgaEngine } from '../services/dga-engine.js';
const dgaEngine = new DgaEngine();

import { extractStoriesFromFile } from '../services/PRD-service.js';
import { LoadNCRfile } from '../services/NCR-service.js';
import { proposePlan } from '../helper/planTools.js';
import { getConfig } from '../services/config-service.js';
import { connectToMcpServer } from '../services/mcpClient.js';
import chalk from 'chalk';

// MCP Integration
let mcpCallTools = null;
let mcpToolDefinitions = [];

async function initMcp() {
    const cliConfig = getConfig();
    const githubToken = process.env.GITHUB_MCP_TOKEN || cliConfig.githubMcpToken;
    if (githubToken) {
        try {
            const github = await connectToMcpServer('https://api.githubcopilot.com/mcp/', githubToken);
            mcpToolDefinitions = github.tools;
            mcpCallTools = github.callTool;
            console.log(chalk.green(`Connected to GitHub MCP — ${github.toolNames.length} tools available.`));
        } catch (error) {
            console.log(chalk.yellow(`Could not connect to GitHub MCP: ${error.message}`));
        }
    }
}

// Initial connection
initMcp();

// Define tool sets by context
const toolSets = {
    core: {
        read_file: (args) => readFile(args),
        list_files: (args) => listFiles(args),
        list_project_structure: (args) => listProjectStructure(args),
        execute_terminal_command: (args) => executeCommand(args),
        read_folder: (args) => readFolder({ folderPath: args.folderPath }),
        list_folder: (args) => readFolder({ folderPath: args.folderPath }),
    },
    project: {
        generate_project_structure: (args) => createProjectSkeleton(args),
        write_file_content: (args) => writeFileContentToDisk(args),
        modify_file: (args) => writeFileContentToDisk(args),
        modify_project_structure: (args) => modifyProjectStructure(args),
    },
    figma: {
        read_figma_design: (args) => {
            const config = getConfig();
            const token = process.env.FIGMA_ACCESS_TOKEN || config.figmaAccessToken;
            return readFigmaDesign(args.figmaUrl, token);
        },
    },
    dga: {
        apply_dga_standard: () => applyDgaStandard(),
        generate_dga_component: (args) => generateDgaComponent(args),
        apply_dga_skill: async (args) => {
            const verified = await dgaEngine.verifyLibraryInstallation();
            if (!verified) return "Error: DGA library not found. Please install the library first.";
            return await dgaEngine.compare(args.figmaAnalysis, args.projectType);
        }
    },
    planning: {
        propose_plan: (args) => proposePlan(args),
    },
    misc: {
        extract_user_stories_from_file: (args) => extractStoriesFromFile(args),
        load_ncr_file: (args) => LoadNCRfile(args),
    }
};

export function getTools(modes = ['core', 'project', 'figma', 'dga', 'planning', 'misc']) {
    const tools = {};
    modes.forEach(mode => {
        if (toolSets[mode]) Object.assign(tools, toolSets[mode]);
    });

    // Add MCP tools to the result if requested and initialized
    if (modes.includes('core') && mcpCallTools) {
        for (const toolDef of mcpToolDefinitions) {
            tools[toolDef.function.name] = (args) => mcpCallTools(toolDef.function.name, args);
        }
    }
    return tools;
}

export function getToolDefinitions(modes = ['core', 'project', 'figma', 'dga', 'planning', 'misc']) {
    const toolsMap = getTools(modes);
    const definitions = [];

    for (const toolName of Object.keys(toolsMap)) {
        if (TOOL_DEFINITIONS_BY_NAME[toolName]) {
            definitions.push(TOOL_DEFINITIONS_BY_NAME[toolName]);
        } else {
            // Check if it's an MCP tool
            const mcpDef = mcpToolDefinitions.find(d => d.function?.name === toolName);
            if (mcpDef) {
                definitions.push(mcpDef);
            } else {
                // Fallback default
                definitions.push({
                    type: 'function',
                    function: {
                        name: toolName,
                        description: `Executes ${toolName}.`,
                        parameters: { type: 'object', properties: {} }
                    }
                });
            }
        }
    }

    return definitions;
}
