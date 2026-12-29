export const createDirectoryTool = {
    type: 'function',
    function: {
        name: 'create_directory',
        description: 'Use this to create a folder, including an empty folder and any missing parent folders.',
        parameters: {
            type: 'object',
            properties: {
                dirPath: { type: 'string', description: 'Folder path relative to the project root.' },
            },
            required: ['dirPath'],
        },
    },
};

// --- Tool 1: skeleton only, NO code anywhere in this schema ---
// This tool's entire job is to plan folder/file PATHS for a NEW project. 
// Do not use this tool on an existing project.
export const generateFileTreeStructure = [
    {
        type: 'function',
        function: {
            name: 'generate_project_structure',
            description:
                'Creates the empty skeleton of a NEW project: its directories and file paths only, with NO code content. ' +
                'Use ONLY for scaffolding a whole new project. For folders use create_directory. After this succeeds, you will call write_file_content ' +
                'once for EACH file listed here, to actually write that file\'s real code. ' +
                'Do not use this for existing projects. For existing projects, use edit_file for targeted changes.',
            parameters: {
                type: 'object',
                properties: {
                    projectName: {
                        type: 'string',
                        description: 'The kebab-case name of the project\'s root folder, e.g. "my-auth-service".',
                    },
                    directories: {
                        type: 'array',
                        items: { type: 'string' },
                        description: 'Flat list of every directory path to create, relative to the project root, e.g. ["src", "src/routes", "tests"].',
                    },
                    files: {
                        type: 'array',
                        items: { type: 'string' },
                        description: 'Flat list of every file path that will need real code written to it later, e.g. ["src/app.js", "package.json", "tests/app.test.js"].',
                    },
                },
                required: [],
            },
        },
    },
];

// --- Tool 2: exactly one file's content per call ---
// Small, focused JSON payload — a single file's code is far less likely
// to have a nesting/escaping mistake than an entire project's worth at once.
export const writeFileContent = {
    type: 'function',
    function: {
        name: 'write_file_content',
        description:
            'Writes the complete, real, production-ready code for ONE file into the project. ' +
            'Use this when creating a new file in a newly generated project skeleton. ' +
            'Never truncate the code and never leave placeholders or TODO comments in place of real logic. ',
        parameters: {
            type: 'object',
            properties: {
                filePath: {
                    type: 'string',
                    description: 'The exact file path to write to.',
                },
                code: {
                    type: 'string',
                    description: 'The complete source code (or manifest content) for this single file. No markdown code fences, no placeholders.',
                },
            },
            required: ['filePath', 'code'],
        },
    },
};

export const editFileTool = {
    type: 'function',
    function: {
        name: 'edit_file',
        description:
            'Replaces an exact text fragment in ONE existing file. Call read_file first in this session. ' +
            'Use replace_all only when every matching occurrence should change.',
        parameters: {
            type: 'object',
            properties: {
                path: {
                    type: 'string',
                    description: 'The file path relative to the project root.',
                },
                old_string: {
                    type: 'string',
                    description: 'Exact existing text to replace.',
                },
                new_string: { type: 'string', description: 'Replacement text.' },
                replace_all: { type: 'boolean', description: 'Replace every occurrence; defaults to false.' },
            },
            required: ['path', 'old_string', 'new_string'],
        },
    },
};

export const executeTerminalCommands = {
    type: 'function',
    function: {
        name: 'execute_terminal_command',
        description:
            'Execute a terminal command in the project directory. Only use this after generate_project_structure ' +
            'and write_file_content have been called for every file. Use this to install dependencies and run scripts ' +
            'to verify the project works, e.g. execute_terminal_command({command: "npm install", cwd: "project-name"}).',
        parameters: {
            type: 'object',
            properties: {
                command: {
                    type: 'string',
                    description: 'The terminal command to execute, e.g. "npm install", "npm run test", "node src/index.js".',
                },
                cwd: {
                    type: 'string',
                    description: 'The directory to run the command in, relative to where the agent is running (usually the generated project\'s folder name). Default is the current directory.',
                },
            },
            required: ['command'],
        },
    },
};
// file executer schema
export const listFilesTool = {
    type: 'function',
    function: {
        name: 'list_files',
        description: 'Recursively lists files under a directory, defaulting to the project root.',
         parameters: {
            type: 'object',
            properties: {
                directory: {
                    type: 'string',
                    description: 'The directory to list files in, e.g. "src", "tests".',
                },
            },        
            required: [],
         }
    }
}

export const listProjectStructureTool = {
    type: 'function',
    function: {
        name: 'list_project_structure',
        description: 'Recursively lists the entire directory and file structure of the project. Use this to understand the codebase of an existing project.',
        parameters: {
            type: 'object',
            properties: {
                directory: {
                    type: 'string',
                    description: 'The root directory to start listing from, e.g. "." for current directory.',
                },
            },
            required: [],
        },
    },
};

export const readFileTool = {
    type: 'function',
    function: {
        name: 'read_file',
        description: 'Reads the contents of a file at the specified path. Useful for reviewing existing code before modifying it.',
        parameters: {
            type: 'object',
            properties: {
                filePath: {
                    type: 'string',
                    description: 'The exact file path to read from, e.g. "src/app.js".',
                },
                offset: { type: 'integer', description: 'Optional 1-based starting line.' },
                limit: { type: 'integer', description: 'Optional maximum number of lines to return.' },
            },
            required: ['filePath'],
        },
    },
};
export const searchTool = {
    type: 'function',
    function: {
        name: 'search',
        description: 'Search project text files with a regular expression; results include file paths and line numbers.',
        parameters: {
            type: 'object',
            properties: {
                pattern: { type: 'string', description: 'Regular expression to find in file lines.' },
                path: { type: 'string', description: 'Optional file or directory path relative to the project root.' },
                glob: { type: 'string', description: 'Optional file glob, such as **/*.js.' },
                ignore_case: { type: 'boolean', description: 'Match without regard to case.' },
            },
            required: ['pattern'],
        },
    },
};
export const webSearchTool = {
    type: 'function',
    function: {
        name: 'web_search',
        description: 'Search the web for current or real-world facts. This is read-only.',
        parameters: {
            type: 'object',
            properties: {
                query: { type: 'string', description: 'The focused question to search for.' },
                max_results: { type: 'integer', minimum: 1, maximum: 8, default: 5, description: 'Maximum number of source links to return.' },
            },
            required: ['query'],
        },
    },
};
export const globTool = {
    type: 'function',
    function: {
        name: 'glob',
        description: 'Find project files by a path pattern, returning sorted project-relative paths.',
        parameters: {
            type: 'object',
            properties: {
                pattern: { type: 'string', description: 'File pattern, such as **/*.component.ts.' },
                path: { type: 'string', description: 'Optional directory path relative to the project root.' },
            },
            required: ['pattern'],
        },
    },
};

export const gitStatusTool = {
    type: 'function',
    function: {
        name: 'git_status',
        description: 'Shows the Git status of the project. This is read-only and does not require approval.',
        parameters: {
            type: 'object',
            properties: {
                path: { type: 'string', description: 'Optional file or directory path relative to the project root.' },
            },
            required: [],
        },
    },
};

export const gitDiffTool = {
    type: 'function',
    function: {
        name: 'git_diff',
        description: 'Shows a Git diff for the project or selected paths. This is read-only and does not require approval.',
        parameters: {
            type: 'object',
            properties: {
                path: { type: 'string', description: 'Optional file or directory path relative to the project root.' },
                staged: { type: 'boolean', description: 'Show the staged diff instead of the unstaged diff.' },
                file: { type: 'string', description: 'Optional file path to include in the diff.' },
            },
            required: [],
        },
    },
};

export const gitCommitTool = {
    type: 'function',
    function: {
        name: 'git_commit',
        description: 'Requires user approval to create a local Git commit. It never pushes to a remote.',
        parameters: {
            type: 'object',
            properties: {
                message: { type: 'string', description: 'Commit message.' },
                files: {
                    type: 'array',
                    items: { type: 'string' },
                    description: 'Optional file paths to stage before committing. If omitted, commits only already staged changes.',
                },
            },
            required: ['message'],
        },
    },
};

export const runTestsTool = {
    type: 'function',
    function: {
        name: 'run_tests',
        description: 'Runs a test script declared in the project package.json through the approved command runner.',
        parameters: {
            type: 'object',
            properties: {
                script: { type: 'string', description: 'Optional npm script name; defaults to test.' },
            },
            required: [],
        },
    },
};

export const readFolderTool = {
    type: 'function',
    function: {
        name: 'read_folder',
        description: 'Lists file names directly inside the specified folder.',
        parameters: {
            type: 'object',
            properties: {
                folderPath: {
                    type: 'string',
                    description: 'The exact folder path to read from, e.g. "src".',
                },
            },
            required: ['folderPath'],
        },
    },
}
export const extractUserStoriesTool = {
    type: 'function',
    function: {
        name: 'extract_user_stories',
        description: 'Extracts user stories from the provided PRD document.',
        parameters: {
            type: 'object',
            properties: {
                stories: {
                    type: 'array',
                    items: {
                        type: 'object',
                        properties: {
                            id: { type: 'string', description: 'auto generated id for each story' },
                            title: { type: 'string', description: 'title of the story' },
                            description: { type: 'string', description: 'description of the story' },
                            acceptanceCriteria: {
                                type: 'array',
                                items: { type: 'string' },
                                description: 'acceptance criteria of the story',
                            },
                        },
                        required: ['id', 'title', 'description', 'acceptanceCriteria'],
                    },
                },
            },
            required: ['stories'],
        },
    }
}
// read figam files through URL
export const readFigmaDesignTool  = {
    type: 'function',
    function: {
        name: 'read_figma_design',
        description: 'Reads a Figma design from a URL and returns a summary of its layout, colors, text content, ' +
            'and structure. Use this when the user shares a Figma link and wants you to build UI matching it. ' +
            'The URL must include a selected node (right-click a frame in Figma -> Copy link to selection), ' +
            'not just a bare file link.',
        parameters: {
            type: 'object',
            properties: {
                figmaUrl: {
                    type: 'string',
                    description: 'The full Figma URL, including the node-id query parameter.',
                },
            },
            required: ['figmaUrl'],
        },
    }
}
export const modifyProjectStructureTool = {
    type: 'function',
    function: {
        name: 'modify_project_structure',
        description:
            'Modifies the directory/file structure of an EXISTING project. Use this to add new files, add new directories, ' +
            'rename, or delete files/folders. DO NOT use this to recreate the whole project. ' +
            'Specify the changes as a list of actions.',
        parameters: {
            type: 'object',
            properties: {
                actions: {
                    type: 'array',
                    items: {
                        type: 'object',
                        properties: {
                            type: { type: 'string', enum: ['create_file', 'create_directory', 'delete_file', 'delete_directory', 'rename'] },
                            path: { type: 'string', description: 'The path of the file/directory to act upon.' },
                            newPath: { type: 'string', description: 'The destination path, required for rename.' },
                            content: { type: 'string', description: 'Initial content for new files.' }
                        },
                        required: ['type', 'path']
                    }
                }
            },
            required: ['actions']
        }
    }
};
// plan mode
export const proposePlanTool  = {
    type: 'function',
    function: {
        name: 'propose_plan',
        description:
            'Use this INSTEAD of any write/delete/execute tool when the user\'s request is large, involves ' +
            'restructuring the project, deleting or moving many files, or otherwise carries meaningful risk. ' +
            'Present a clear, numbered, step-by-step plan and STOP — do not make any changes until the user ' +
            'explicitly approves. Small, simple, low-risk requests do NOT need this — use your normal tools directly.',
        parameters: {
            type: 'object',
            properties: {
                plan: { type: 'string', description: 'The numbered step-by-step plan, in plain text.' },
            },
            required: ['plan'],
        }
    }        
}
export const exitPlanModeTool = {
    type: 'function',
    function: {
        name: 'exit_plan_mode',
        description: 
            'Call this after presenting a plan and receiving the user\'s reply, once you have judged whether ' +
            'they approved it or want changes.',
        parameters: {
            type: 'object',
            properties: {
                approved: { type: 'boolean', description: 'true if the user approved the plan, false if they want changes.' },
                reason: { type: 'string', description: 'If not approved, a short summary of what they want changed.' },
            },
            required: ['approved']
        }
    }
}

export const applyDgaStandardTool = {
    type: 'function',
    function: {
        name: 'apply_dga_standard',
        description: 'Analyzes project files (HTML/CSS) against the cached DGA Design System to identify and suggest standardization changes.',
        parameters: {
            type: 'object',
            properties: {},
            required: [],
        }
    }
};

export const listFolderTool = {
    type: 'function',
    function: { ...readFolderTool.function, name: 'list_folder' },
};

export const extractUserStoriesFromFileTool = {
    type: 'function',
    function: {
        name: 'extract_user_stories_from_file',
        description: 'Reads a requirements document and extracts user stories from it.',
        parameters: {
            type: 'object',
            properties: {
                filePath: { type: 'string', description: 'Path to the requirements document.' },
            },
            required: ['filePath'],
        },
    },
};

export const loadNcrFileTool = {
    type: 'function',
    function: {
        name: 'load_ncr_file',
        description: 'Loads the NCR file specified on the command line at startup.',
        parameters: { type: 'object', properties: {}, required: [] },
    },
};

export const generateDgaComponentTool = {
    type: 'function',
    function: {
        name: 'generate_dga_component',
        description: 'Generates Angular component code using the installed DGA library.',
        parameters: {
            type: 'object',
            properties: {
                componentName: { type: 'string', description: 'Component name, such as button or DgaButton.' },
                props: { type: 'object', description: 'Requested component properties and design context.' },
            },
            required: ['componentName'],
        },
    },
};

export const applyDgaSkillTool = {
    type: 'function',
    function: {
        name: 'apply_dga_skill',
        description: 'Checks a Figma design summary for matches in the installed DGA library.',
        parameters: {
            type: 'object',
            properties: {
                figmaAnalysis: { type: 'string', description: 'Design summary from read_figma_design.' },
                projectType: { type: 'string', description: 'Target project type or framework.' },
            },
            required: ['figmaAnalysis', 'projectType'],
        },
    },
};
