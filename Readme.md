# Amon CLI

An AI-powered command-line coding agent, built from scratch in Node.js — no agent framework, no LangChain. A hand-rolled tool-use loop with multi-provider LLM fallback, structured project scaffolding, GitHub and Figma integration, and requirements-document-driven builds, implemet the os from node so once the user install the node modules the aget can be opened at any folder in your device by typing amon command in the cmd or terminal if the user didn't install the node modules the agent will not be opened and the user must run the agent from the directory where the node modules are installed by typing node server.js .

## Features

### Core agent
- **Hand-built tool-use loop** — no third-party agent SDK. Full control over the request/response cycle, tool dispatch, and error handling.
- **Multi-provider fallback, three tiers** — tries free providers first, only falls to paid as a last resort:
  1. **Groq** (free tier — Llama, GPT-OSS, Qwen models)
  2. **OpenRouter** (free tier — additional community/provider models)
  3. **Claude** (Anthropic API — optional, paid, used only if the first two tiers are exhausted)
- **Two-phase project building** — plans the file/folder skeleton first (no code), then writes each file's real content in a separate step. Keeps individual requests small and reliable, even for large projects.
- **Session persistence** — conversations and project state survive across restarts. Old sessions are automatically archived (never silently overwritten) whenever a new NCR or PRD file is loaded.
- **Skip control** — press `s` during a build to abort the current step and return control to you, without losing the rest of the session.

### RAG & Long-Term Memory
- **Amon now has a RAG (Retrieval-Augmented Generation) system.** Amon can "read" your local project files, documentation, and design specifications, store them in a persistent vector database, and automatically retrieve relevant information for context-aware code generation. 
- **Automatic context injection.** Amon detects when a query needs external knowledge, retrieves the necessary context from its Long-Term Memory, and injects it into the system prompt automatically.

### Developer Mode & Strict DGA Adherence
- **Strict DGA-Token Adherence.** Amon is now constrained by strict developer rules: it must retrieve component specifications and CSS tokens from the RAG knowledge base. It is forbidden from calculating or approximating styles (e.g., hover colors) and must strictly use authoritative CSS custom properties (e.g., `var(--dga-primary-color)`).
- **Few-Shot Pattern Adherence.** Amon has been trained using a Few-Shot pattern to handle design specifications, ensuring it behaves as a professional developer—looking up precise values or failing safely if a required token is missing.

### Tools available to the agent (Updated)
| Tool | What it does |
|---|---|
| ... | ... |
| `index_project_data` | Indexes local project files into the RAG Vector Store |
| `retrieve_context` | Retrieves context from the Vector Store based on user queries |
| ... | ... |

### Requirements-driven building
- **NCR mode** — hand the agent a requirements document (Markdown or **PDF**) and it scaffolds the whole project from it.
- **PRD mode** — hand it a product requirements document; it extracts distinct user stories, shows them to you, lets you **reorder and skip** which ones to build, then implements each one sequentially against the same project.
- **User Requirements mode** — hand it a requirements document (Markdown or **PDF**) and it scaffolds the whole project from it.

### Interactive UI
- Persistent input box with live **`@`-mention autocomplete** — type `@` and a dropdown of matching files/folders appears, narrowing as you type, navigable with arrow keys and Tab to select.
- Colored, labeled scrollback with a live spinner while the agent is working.
- The agent identifies itself as **Amon**.

### Security
- API keys are stored locally (not in your shell history or a plaintext `.env` you might commit) and are **automatically cleared after 30 days**, prompting you to re-enter them.
- Keys can also be supplied via environment variables (`.env`) if you prefer, which take priority over saved config.

## Setup

```bash
npm install
```

On first run, you'll be prompted to enter API keys for whichever providers you want to use. At minimum, set up **Groq** (free + paid) to get started:

- **Groq** (free + paid): console.groq.com
- **OpenRouter** (free + paid): openrouter.ai/keys
- **Anthropic / Claude** (optional, paid): console.anthropic.com
- **Google / Gemini** (optional, free + paid): console.cloud.google.com/apis/credentials
- **GitHub MCP token** (optional): a fine-grained Personal Access Token from GitHub -> Settings -> Developer settings
- **Figma access token** (optional): Figma -> Settings -> Security -> Personal access tokens

## Commands

### Starting the agent

```bash
node server.js or simplly amon
```
Starts a normal interactive session (or resumes your last one, if any).

```bash
node server.js ./requirements.md
node server.js ./requirements.pdf
```
Builds a project directly from an NCR (requirements) file — Markdown or PDF.

```bash
node server.js --prd ./product-requirements.md
node server.js --prd ./product-requirements.pdf
```
Extracts user stories from a PRD, lets you choose which to build and in what order, then builds them one by one.
also user can set the prd name when the agent start. and it will start working on the prd directly, no need to wait for the user input

### Inside a session

| Input | What it does |
|---|---|
| Any plain message | Talk to Amon normally — describe what to build or change |
| `@partial/path` | Reference an existing file — live autocomplete shows matches as you type; **Tab** inserts the selected path |
| `s` (during a build) | Skip the current step and return control to you (immediately interrupts the agent) |
| `exit` | Save the session and quit |
| `/model` | Open the model selector |
| `/stats` | View model usage statistics |
| `/clear-memory` | clear agent memory |
| `/clear` | Clear the session and start a new one, also clear api keys |
| `up / down arrows` | Use this to navigate the chat history |
### DGA Standardization (Figma Design System)

| Command | What it does |
|---|---|
| `cache_figma_design(figmaUrl)` | Fetches Figma designs from the URL and caches components into the persistent `dga-standard/COMPONENT_MAPPING.json` brain. |
| `apply_dga_standard()` | Analyzes project HTML/CSS files against the cached components in the "Brain", identifies discrepancies, and applies fixes. |

*How to use with Amon Agent:*
1. **Cache Design:** Tell the agent: "Run the `cache_figma_design` tool with the URL: `https://www.figma.com/design/...`"
2. **Apply Standards:** Tell the agent: "Please apply DGA standardization by calling the `apply_dga_standard` tool."
3. **Automatic Enforcement:** The agent automatically scans mapped components, retrieves their specs from the `dga-standard/COMPONENT_MAPPING.json` brain, and applies compliant HTML/CSS.

*Adding Components Manually to the Brain:*
- You can tell the agent: "Amon, please add this content to the Brain as a component named 'MyComponentName'."
- The agent will automatically structure and add it to `dga-standard/COMPONENT_MAPPING.json`.
### PRD story selection

When prompted with a numbered list of extracted stories:
- `all` — build every story, in the order listed
- `1,3,2` — build only stories 1, 3, and 2, **in that order** (also lets you skip any story not listed)
- `none` — cancel and return to normal interactive mode

## Project structure

```
server.js                  # Entry point - session/NCR/PRD pre-flight, then launches the UI
ink-main.js                # Interactive UI (Ink) - chat loop, @-autocomplete
ai/
  schemas.js                # Tool definitions (JSON Schema)
  prompts.js                 # System instruction and blueprint prompts
services/
  agentAge.js                 # Agent age checking and security 
  ai.js                       # main ai caller for models (groq, openrouter, claude)
  aiClient.js                 # Multi-provider fallback logic
  anthropicAdapter.js         # Translates between OpenAI-shaped calls and Anthropic's Messages API
  geminiAdapter.js            # Translates between OpenAI-shaped calls and Google's Gemini API
  check-key.js                # checks for api keys and prompts user to enter them if missing
  config-service.js              # Persistent API key storage
  figmaClient.js               # Figma REST API client
  file-executer.js             # Project skeleton/file-writing, session save/load/archive
  mcpClient.js                 # Generic MCP client (used for GitHub)
  handleInputChange.js         # handle the @ for file and auto completion
  commandExecutor.js           # Shell command execution
  extractFiles.js               # @mention file-context injection
  mentionAutocomplete.js        # Live @-autocomplete matching logic
  NCR-service.js / PRD-service.js  # Requirements-document loading and story extraction
  config-service.js              # Persistent API key storage
  Skip-service.js                 # Mid-build skip control
  model-selector.js              # Opens the model selector
```

## Tech stack

Node.js (ESM) - Groq SDK - OpenAI SDK (for OpenRouter) - Anthropic SDK - Google Gemini SDK - Model Context Protocol SDK - Ink (React for CLI) - chalk - conf - inquirer - pdf-parse