# Amon CLI Development Plan

Dec 18, 2026 · @Mohammed

## Goal and principles

Goal: make Amon a CLI agent I can rely on for daily work. It reads code, edits it precisely, runs commands safely, and never reports “done” unless the work actually happened.

The plan has 5 phases. Each phase lives on its own branch and merges into main only after its tests pass. Each phase is one spec for the SDD workflow in Orca (ADE). The order is deliberate: safety net first, then core fixes, then new tools, then the interface.

**Principles:**

- **Correctness before features:** every tool returns a real result or a clear error.
- **No writes without approval:** every file change or terminal command is shown first and I approve it, unless I turned on auto-approval myself.
- **One small change at a time:** each commit changes one thing, so if something breaks I can revert it easily.
- **Same model for the whole task:** no silent model switching in the middle of the work.

## How we keep changes from breaking anything

The project has no tests today, so any change could break something without anyone noticing. That is why Phase 0 is entirely a safety net, and no code changes happen before it.

Rules for every phase:

1. **One branch per phase:** work happens on `feature/...`, and main stays working at all times.
2. **Tests first:** before changing any part, write a test that captures its current behavior. After the change, the old test must still pass, and the new one too.
3. **Manual smoke test before merge:** run the same fixed scenarios (defined in Phase 0) and confirm the results are the same or better.
4. **Feature flag for big changes:** any new behavior that could affect the work (such as removing intent detection) gets a config setting that restores the old behavior.
5. **No merge without reviewing the diff:** I review every changed line before it enters main.
6. **Tag before every big merge** (`v0.1-before-phase1`, for example), so I can roll back in seconds if something breaks.

## Phase 0: Safety net

Branch: `chore/safety-net`. This phase changes no behavior in Amon. It only sets up a way to tell when something breaks.

- [x] ✅ Add a lightweight test runner (`node:test`, built into Node, no new dependency) and an `npm test` script.
- [x] ✅ Build a **mock provider**: a fake model that returns recorded responses, so tests run without API keys and without spending tokens.
- [x] ✅ Write tests that capture the current behavior of the parts that will change: `writeFileContentToDisk`, `readFile`, `executeCommand`, `pruneContext`, and `getTools`.
  - [x] ✅ `executeCommand`
  - [x] ✅ `writeFileContentToDisk` and `readFile`
  - [x] ✅ `pruneContext` and `getTools` (found: `getToolDefinitions` throws because `TOOL_DEFINITIONS_BY_NAME` is never defined; locked in by a test, fixed in Phase 1 item 1.1)
- [x] ✅ Write a `SMOKE-TESTS.md` file with 8 fixed scenarios to run by hand before every merge:
  - A casual greeting (“how are you”) with no tool calls
  - Create a simple HTML and CSS project with no frameworks
  - Create an empty folder and confirm it was actually created
  - Edit one line in an existing file
  - Run a command (`npm -v`), refuse it once and accept it once
  - `/model` and switch models
  - Run a PRD from `sample-prd.md`
  - Stop in the middle of a task
  - [x] ✅ Baseline results recorded in `SMOKE-TESTS.md`: 3 pass (1 greeting, 6 `/model`, 7 PRD), 5 fail (2, 3, 4, 5, 8)
  - [x] ✅ Find out why every model failed during the smoke run (rate limit, expired key, or code bug), without opening any key. Result: mostly a code bug, plus some provider limits:
    1. Pressing `1` to approve in the inquirer prompt is also sent to the Ink chat input as a message (`ink-main.js` keeps `TextInput` active while the agent works).
    2. That stray user message lands between a tool call and its result, so Gemini rejects the conversation with HTTP 400 (“function response turn comes immediately after a function call turn”).
    3. Each failed model is removed for the rest of the session (`services/aiClient.js`, `failedModels`), so one broken turn knocks out every model.
    4. When all models are gone, `aiClient.js:375` returns `console.log(...)` (undefined), so the user sees “The AI returned an empty response”.
    5. Provider side: Gemini 3 Flash Preview returned 429 (quota), Gemma 4 31B 503 (busy), one model timed out. Gemini 3.1 Flash Lite answered 200, so the keys are valid.
  - [x] ✅ Re-run scenarios 4 and 5 for a real baseline: both FAIL. 4: hangs after approval, HTTP 400, `notes.txt` unchanged. 5: refusal blocks the command, but the repeat gets no prompt; after a restart, Accept runs `npm -v` once and the `1` is also sent as a chat message
  - [x] ✅ Re-run scenario 2 for a real baseline: FAIL. With approvals given, it hangs after HTTP 400 and leaves an empty `generated-app`; no HTML or CSS written
- [ ] Add the shebang `#!/usr/bin/env node` as the first line of `server.js`, and confirm `npm link` makes the `amon` command work.
  - [x] ✅ Shebang added
  - [ ] `npm link` and `amon` confirmed by hand (owner)
- [x] ✅ Tag `v0.1-baseline` on main before starting Phase 1. (merged as `d1052a6`, tag pushed)

The phase is done when `npm test` passes and all 8 scenarios are recorded with their current results, including the failing ones. Those failing scenarios are exactly what Phase 1 will fix.

## Phase 1: Core fixes

Branch: `feature/core-fixes`. This is the most important phase, because it fixes the reason Amon says “done” without doing anything. Each item here is its own commit.

| # | Change | File | Why | Test |
| --- | --- | --- | --- | --- |
| 1.1 ✅ | Wire the tools to the real schemas in `ai/schemas.js` instead of `"Executes X"`, and fix `getToolDefinitions`, which crashes because `TOOL_DEFINITIONS_BY_NAME` is never defined | `kernel/engine.js` and `kernel/registry.js` | The model currently doesn’t know what arguments a tool takes, so it calls tools empty | Every tool in `getTools` has a schema with `required`; the test fails if any tool is missing one. The Phase 0 test that expects the `ReferenceError` is replaced by one that expects real definitions |
| 1.2 ✅ | Validate arguments before execution (zod is already installed) | `kernel/engine.js` | A tool called without `filePath` must return a clear error to the model, not “Successfully wrote undefined” | Calling `write_file_content` without `code` returns an error |
| 1.3 ✅ | Wrap `JSON.parse` in try, and return the error to the model as the tool result | `kernel/engine.js` | Malformed arguments currently crash the whole session | Mock returns broken JSON, and the session continues |
| 1.4 ✅ | Maximum loop limit (25 steps, configurable) | `kernel/engine.js` | `while (true)` can keep spending tokens forever | Mock keeps requesting a tool; the loop stops at the limit with a clear message |
| 1.5 ✅ | Path guard: every read and write must stay inside the project folder | `services/file-executer.js` | `../../` can currently write anywhere on the machine | Writing to `../outside.txt` is refused |
| 1.6 ✅ | Verify results after execution: after a write, read the file back and return its size; after creating a folder, confirm it exists | `services/file-executer.js` | So success is real | The test confirms the file actually exists on disk |
| 1.7 ✅ | Move approval from inquirer to Ink, cover file writes too, not only commands, and disable the chat input while the agent is working or waiting for approval | `services/approvalGate.js` and `ink-main.js` | Both read the keyboard at the same time, and writes currently need no approval. Confirmed in Phase 0: the approval key `1` is also sent as a chat message, lands between a tool call and its result, and makes Gemini reject the turn with HTTP 400. This is the main reason scenarios 2, 4 and 5 fail | Refusal scenario in `SMOKE-TESTS.md`; a test confirms no user message can be added between a tool call and its result |
| 1.8 ✅ | Remove intent detection and the memory update after every file, both behind a feature flag | `kernel/engine.js` | They double cost and time. Memory updates once at the end of the task | Fewer calls per task, and the old behavior returns when the flag is on |
| 1.9 ✅ | Run RAG only when the mode needs it (DGA, for example) | `kernel/engine.js` | “How are you” doesn’t need a vector store search | The greeting scenario doesn’t call the retriever |
| 1.10 ✅ | `pruneContext` never separates a tool call from its result | `services/aiClient.js` | OpenAI and DeepSeek reject the conversation if they are separated | Test with messages that cross the limit at a tool call |
| 1.11 ✅ | Failed models are retried after a few minutes (cooldown) instead of being removed for the whole session | `services/aiClient.js` | Any temporary 429 removes the model until the app closes | A model that failed once comes back after the cooldown |
| 1.12 ✅ | The model stays fixed for the whole task, and a warning appears if it changes | `services/aiClient.js` | A task can start on Groq and finish on Kimi without you knowing | The warning appears when fallback kicks in |
| 1.13 ✅ | When all models fail, return a real error instead of `return console.log(...)` | `services/aiClient.js` | It currently returns undefined | The test confirms the message reaches the user |
| 1.14 ✅ | Stopping actually works: the signal reaches `kernel.run` and every call, and the key becomes Esc instead of `s` | `services/ai.js`, `kernel/engine.js` and `ink-main.js` | Stopping currently doesn’t stop anything, and the `s` key triggers a skip while typing | Stop scenario in `SMOKE-TESTS.md` |
| 1.15 ✅ | After a refused action, the agent tells the user and ends the turn cleanly instead of hanging or retrying forever | `kernel/engine.js` | Found in the Phase 0 smoke run: scenario 2 hung for over 3 minutes after one refusal | Mock returns a tool call, approval is refused, and the loop ends with a clear message |
| 1.16 ✅ | Creating an empty folder uses a direct folder tool, not a whole project skeleton | `services/file-executer.js`, `kernel/registry.js` and `ai/schemas.js` | Found in the Phase 0 smoke run: asked for a `photos` folder, Amon proposed a `generated-app` skeleton instead | The test creates a folder, confirms it exists on disk and is empty |
| 1.17 ✅ | Restore saved sessions: `initializeMessages` calls the async `loadSession()` without `await`, so it gets a Promise and every session starts fresh | `kernel/engine.js` | Found while preparing Phase 1: saved work is never loaded back | A saved session for the current folder is loaded on start; a session from another folder is not |

**Phase 0 todo tests that Phase 1 must turn into passing tests:**

- [x] ✅ Path escaping the project folder is refused (1.5)
- [x] ✅ A missing `filePath` or `code` returns an error (1.2)
- [x] ✅ `pruneContext` never separates a tool call from its result (1.10)
- [x] ✅ Every tool has a real JSON schema with `required` (1.1)

The phase is done when all 4 todo tests above pass, smoke scenarios 2 (HTML), 3 (empty folder), 5 (refuse and accept a command) and 8 (stop) pass, scenario 4 either passes or shows a clear error that reaches the user, and the rest of the 8 keep working. ✅ Met: all 8 pass (3 and 4 after fixes J1, J2, J3, re-run in 0be407a).

## Phase 2: Tools

Branch: `feature/tools`. These are the tools Amon needs to work on real, existing projects, not only to build new projects from scratch. Every tool has a schema and a test.

| Tool | What it does | Notes |
| --- | --- | --- |
| `edit_file` | Replaces a specific piece of text with new text inside a file | The most important tool in this phase. Returns an error if the old text is missing or appears more than once. The file must have been read in the same session before editing |
| `search` | Searches for a word or regex in the code | Returns the file name and line number, and skips `node_modules` and `.git` |
| `glob` | Finds files by pattern, such as `**/*.component.ts` | A faster alternative to `list_files` for large projects |
| `read_file` (improved) | Reads part of a file by line numbers (offset and limit) | So large files don’t eat the context |
| `git_status` and `git_diff` | Read the state of the repo | Read-only, no approval needed |
| `git_commit` | Makes a commit | Needs approval, and never pushes |
| `run_tests` | Runs the project’s test command | Detects the command from `package.json` |

Tool progress:

- [x] ✅ `edit_file` (E1, 111356b), see the `modify_file` item below.
- [x] ✅ `read_file` ranges (R1, efb58e8): optional `offset`/`limit`, numbered lines plus a "lines X-Y of N" note; no arguments keeps the old behavior.
- [x] ✅ `search` (R1, e0563c2 + b59b711): regex or word, `file:line: text`, optional path/glob/ignore_case, skips `node_modules`, `.git` and binary files, capped at 200 with a note.
- [x] ✅ `glob` (R1, ca92265 + b59b711): sorted relative paths, `**` patterns, skips `node_modules` and `.git`, capped at 200 with a note. Registry now has 20 tools; 164/164 tests pass.
- [x] ✅ `git_status`, `git_diff`, `git_commit`, `run_tests` (G1 a5cf036 + 1de7574, registered in G2 0621743): git runs without a shell; status/diff are read-only, diff capped at 2000 lines; `git_commit` asks for approval, stages only the listed files, returns the verified HEAD hash and never pushes, amends or skips hooks; `run_tests` reads the script from `package.json` and runs through `commandExecutor` (same approval and abort). Read-only tools in core mode, `git_commit` in project mode; 9 + 12 tests pass.

Also in this phase:

- [ ] **Refresh the model lists for every provider** (`services/aiClient.js`: Groq, OpenRouter, Claude, Gemini, DeepSeek, Kimi, and `services/modelSelector.js`). Remove models the provider has deleted or retired, and add the current models. Check each one against the provider's live model list API, not from memory. Found in the Phase 1 smoke runs: every request first walks through dead or failing models (all Groq models, OpenRouter, Claude, then `gemini-3-flash-preview` and `gemma-4-31b-it`) before one answers, so Amon prints "Groq exhausted…" and is very slow. Done when a script lists each configured model as alive or gone, the lists contain only alive models, and a simple prompt gets its first answer from the first tier that has a key.
  - [x] ✅ M1 (1ab3b17): `npm run check-models` script added with 7 tests; Gemini list refreshed (3.1-flash-lite, 3.5-flash-lite, 3.6-flash alive; 3-flash-preview kept last for its 429 quota; gemma-4-31b-it, gemma-4-26b-a4b-it and 3.5-flash dropped as 503 or timeout). 132/132 tests pass.
  - [x] ✅ Owner replaced the Groq and OpenRouter keys. Rechecked: Groq dropped `llama-3.3-70b-versatile`, `qwen/qwen3.6-27b`, `llama-3.1-8b-instant` (GONE) and added `qwen/qwen3.8-27b`; list is now gpt-oss-120b, gpt-oss-20b, qwen3.8-27b, all ALIVE. OpenRouter dropped `anthropic/claude-3-haiku` (GONE); all 9 others ALIVE.
  - [x] ✅ (M3, 9c695de + 08e4bfc: `disabledProviders` in config or `AMON_DISABLED_PROVIDERS` env; `claude` and `anthropic` mean the same; a disabled provider is skipped in the fallback chain and not reported as missing. Owner sets `["claude"]` himself.) Claude: the owner keeps the Claude key out of use for now (paid subscription, not for testing). Its list stays unverified. Add a way to turn a provider off (for example a `disabledProviders` setting) so the Claude tier is skipped without deleting the key. DeepSeek and Kimi have no key.
- [x] ✅ (T1, 2f6eade: timed from abort() with a 5 s limit, child exit polled, child stopped in teardown; 5/5 standalone runs pass) Make `abort stops a running command promptly` in `tests/command-executor.test.js` less timing-sensitive: it requires under 2 s and failed twice (2.2 s, 4.0 s) while the machine was busy, then passed 4 of 4 runs.
- [x] ✅ (M3, 9c695de + 08e4bfc: `.env` is loaded from Amon's install folder, never from the project; one startup line per enabled provider with no key; the first-run key setup still runs when no key exists at all; 5 tests in `tests/key-loading.test.js`. Closes the startup key report left open in M2.) **Load keys no matter which folder Amon starts in.** Today `dotenv.config()` reads `.env` from the current folder, so the keys in `D:\Amon-CLI\.env` are only seen when Amon runs inside `D:\Amon-CLI`; in any other project only the saved Gemini key exists. Keep keys in Amon's own config (`amon` key setup) or load the `.env` next to Amon's install, and never read a project's `.env` for Amon's keys.
- [x] ✅ (M2, 3cf36bf: 45 s limit per call with no SDK retries; 401/403 skips the provider for the session with one warning; 404 or "decommissioned" skips the model for the session; 429, 5xx and timeouts keep the 3-minute cooldown; 11 new tests, 143/143 pass. Live check from `D:\Amon-CLI`: first answer in 0.7 s via groq:openai/gpt-oss-120b. Still open: the startup key report, which moves to the key-loading step below.) **Fail fast on dead models**: give each model call a short timeout, and skip a model for the rest of the session (not only 3 minutes) when it returns "model not found / decommissioned" (404 or 400) or an invalid key (401). Report a missing or invalid key once at startup instead of on every request.
- [x] ✅ (E1, 111356b: exact byte-level replace, must read first, errors for missing/duplicate/same text and paths outside the project, approval gated, verified on disk; whole-file overwrite asks "Overwrite the whole file"; 2000-line mixed CRLF test shows only one line changes) `modify_file` becomes `edit_file`, and any full rewrite of an existing file requires explicit approval.
- [x] ✅ (K1, 6045e1d: abort runs `taskkill /PID <pid> /T /F` without blocking, falls back to `child.kill()`, and settles as cancelled; the former `test.todo` is now a passing test; 168/168 pass on two runs with no leftover child processes) **Stopping a command must kill its child process on Windows.** Found by T1: after abort, `executeCommand` settles as cancelled in ~0.2 s, but in the worker's runs the `node -e` child was still alive 5 s later (recorded as a `test.todo` in `tests/command-executor.test.js`; it did not reproduce in the coordinator's runs, and old orphaned test children with 10-minute timers were found and killed). Kill the whole process tree (e.g. `taskkill /T /F` on Windows).
- [x] ✅ (P1, 26d4f68: 1,570-character base, down from 7,877, plus six mode parts the engine adds only for the active mode; moved rules kept word for word; base lists the real tools including the git tools and `run_tests`; 3 prompt tests, engine 29/29) Split the system prompt into a short base part plus one part per mode (DGA and planning). DGA rules are not repeated in the base prompt.
- [x] ✅ (P1, 26d4f68) Remove the “expert with no limits” line and the model introduction line from the prompt.

The phase is done when Amon can edit one line in a large file without touching the rest of it, confirmed by a test that compares the file before and after the edit. ✅ Met by `tests/edit-file.test.js` ("edit_file changes one line in a 2000-line mixed CRLF file byte for byte"); 168/168 tests pass. Owner confirmation in the real app is gate G2.

## Phase 3: Interface

Branch: `feature/ui`. The goal is to see what Amon is doing while it does it, and to approve changes while looking at them.

- [x] ✅ **Status line shows the real model** (found in the G2 check: it showed `gemini:gemma-4-31b-it`, an old `/model` choice that was neither used nor still in the lists). Now the status line shows the model that answered last, `<model> (selected)` after `/model` until it answers, or `auto`. At startup a saved choice that still exists is used again; a removed one is deleted with one notice ("Saved model … is no longer available; using automatic selection."). 5 new tests in `tests/model-label.test.js`; 173/173 pass. Checked by hand in the real app: notice and `auto` at startup, real model after the first answer, `/model` choice used and remembered after a restart.
- [x] ✅ (P2, b8485a8: 8 tests; real app: no Ollama entry, only curated lists of providers with a key) **Model picker shows only usable models** (owner request): `/model` lists only providers that have a key and are not disabled, never the disabled Ollama entry, and hides models or providers already skipped in this session (rejected key, deleted model). Lists stay checked with `npm run check-models`.
- [x] ✅ **Online search** (owner request): a `web_search` tool. For questions that need current or outside facts (people, news, prices, docs), Amon says it is searching online, searches, and answers with the source links. Owner first chose Gemini's Google Search, but the free Gemini plan refuses it (429 on every model), so the owner switched to OpenRouter's web plugin with the existing OpenRouter key (small cost per search). Built in W1 (a81212e, c24504d, 675057b): 5 tests pass; one real search answered in 2.0 s with 3 sources. Tried in the real app: an explicit "search online" request searched and fell back from Groq (429) to OpenRouter correctly, but the model searched for "2024" and answered "who is the CEO" from memory. Fixed in 4d7db83: the system prompt now starts with today's date and tells the model to search for facts that change. Rechecked: it searched by itself. Sources fixed in W2 (a05fb9c): Amon appends any source links the model left out. Real app: "What is the latest stable version of Python right now?" searched by itself for "…Python 2026", answered Python 3.15.3 (December 8, 2026) and listed 5 sources. 191/191 tests pass.
- [x] ✅ **Streaming** (S1, bc5e228; registry mock fix 360144e): OpenAI-compatible, Gemini and Anthropic streams; partial text is cleared before a fallback; 5 tests, 184/184 pass. Real app: the spinner showed until the first text, then the reply grew 807 → 1,977 → 3,048 → 3,514 characters and was added to the history once.
- [x] ✅ (see above) **Streaming:** the reply appears as it is written, instead of “Thinking...” followed by the whole reply at once.
- [x] ✅ (K1, 629d489: marked + marked-terminal, 4 tests, 199/199 pass; real app: no raw ** or ``` left, list and code block formatted) **Markdown and syntax highlighting:** code appears colored and formatted.
- [x] ✅ (T3, 47aa98b + a3dbc5d, finished in e7788db: one line per tool with parsed arguments and labels for every Phase 2 tool, `read_file` shows its offset/limit lines; output folds to the last 5 lines with "N more lines", Ctrl+O expands; console output during a turn removed or sent to the UI as `Warning:` lines (model fallback, rejected keys, GitHub MCP, Figma); a test spies on console.log for a tool turn; every test file passes alone, `npm test` 210/210. Not checked in the real app yet; that is the phase gate.) **Live tool activity:** one line per tool (`✎ Writing src/app.ts`, `$ npm install ✓`), with long output collapsed and expandable.
  - [ ] Console output still possible inside Ink, outside T3's scope: `vectorStore` embedding errors, `extractFiles` and `mentionAutocomplete` warnings. Check them during the smoke run.
- [x] ✅ (D1, 67d4fdf + fix f322b03 for an empty context line found in the real app; real app: red/green hunk "@@ -12,7 +12,7 @@" before the edit, "Accept all in this task" auto-accepted the second file, both edits correct, CRLF kept; 202/202 pass) **Diff before every edit:** added lines in green and removed lines in red, with Accept, Reject, and “Accept all in this task” under it.
- [x] ✅ (U1, 484c17e; real app: "groq:openai/gpt-oss-120b · 7725 tokens · ~\AppData\Local\Temp\…") **Status bar:** current model, token count for the session, and the working folder.
- [x] ✅ (U1; real app: typing /cl lists /clear and /clear-memory; /help prints all five commands) **Slash command menu:** typing `/` shows the commands with a short description, plus a new `/help`.
- [x] ✅ (U1; real app shows "You:" and "Amon:") **Role names:** `You` and `Amon` in different colors instead of `user:` and `agent:`.
- [x] ✅ (U1; welcome is two lines, the 30-day key line and brain-keyword guard are gone) **Cleanup:** remove the “brain keywords” guard, and cut the welcome message down to two lines.
- [x] ✅ **Fixes from the owner's real run** (F1; prompt "what models do you support" with only a Gemini key failed with `Function call is missing a thought_signature`): 059edb3 keeps Gemini 3 `thoughtSignature` on tool calls through reply, stream merging and history, so tool calls on Gemini no longer break the turn; 33705c2 hides `web_search` when there is no enabled OpenRouter key; 27dea2e answers questions about Amon itself from its real model list instead of searching. `npm test` 214/214 (coordinator run; the abort test failed only inside the worker's sandbox and passes 3/3 here).

The phase is done when every scenario in `SMOKE-TESTS.md` passes in the new interface, with no inquirer or ora output appearing inside Ink.

## Phase 4: Polish

Branch: `feature/polish`. These are the things that turn Amon into a daily work tool rather than an experiment.

- [ ] **`AMON.md` file:** holds the project’s rules and is read automatically at the start of every session. Add an `/init` command that writes a first draft of it after reading the project.
- [ ] **Approval modes:** `ask` (default) and `auto-edits` (auto-approves file edits only; commands still ask). The mode is switched with `/mode`.
- [ ] **Non-interactive mode:** `amon -p "..."` prints the reply and exits, so I can use it in scripts.
- [ ] **Model list in a config file** instead of hardcoded, so I can update it without changing code.
- [ ] **Dependency cleanup:** confirm `langchain` and `@langchain/core` are unused and remove them, and remove the `path` package from npm.
- [ ] **Clean install works with current npm:** newer npm blocks the install scripts of `sharp` and `protobufjs`, so a fresh `npm install` gives an Amon that crashes at startup (`sharp-win32-x64.node` not found). Found in Phase 0. Fix it with npm's `allowScripts` setting, or load `@xenova/transformers` only when RAG is used.
- [ ] **Line endings for `server.js`:** `npm link` and `npm install -g` rewrite the bin file to LF, which leaves `server.js` modified in git. Found in Phase 0. Add a `.gitattributes` rule (`server.js text eol=lf`).
- [ ] **More git tools** (owner request): `git_pull`, `git_push`, `git_log`, `git_branch` and `git_checkout`, next to the existing `git_status`, `git_diff` and `git_commit`. Push always asks for approval and never force-pushes; pull refuses to run when there are uncommitted changes and says why; checkout refuses when it would discard uncommitted changes. Git runs without a shell, as the Phase 2 git tools do. Plain git uses the machine's normal git login, not the GitHub MCP token.
- [ ] **GitHub token (owner):** the `GITHUB_MCP_TOKEN` in `.env` is rejected at every startup ("Could not connect to GitHub MCP … token authentication failed"). Replace it to use the GitHub tools (issues, pull requests); plain git does not need it.
- [ ] **Link the new version (owner, after Phase 3):** the global `amon` command still points to the old folder `D:\cluade-agent`. Run `npm link` in `D:\Amon-CLI` after the Phase 3 merge, check `amon` starts the new version from any folder, and that the old shim does not come first on PATH.
- [ ] **Name fixes:** `listMathcingEntries`, `file-executer`, and `kernal-plan`.
- [ ] **`package.json`:** fill in the description, author, and repository.
- [ ] **New README:** installation, supported models, commands, and a screenshot or GIF of the interface.

The phase is done when I can install Amon on a clean machine with `npm install -g` and use it on a real work project without going back to the code.

## Definition of done

Amon is ready to rely on for work when all of these are true:

- [ ] No tool returns “success” without verifying the result on disk.
- [ ] No write or command happens without my approval, except in a mode I turned on myself.
- [ ] Amon edits part of a file without rewriting the whole file.
- [ ] Stopping actually halts the work in under two seconds.
- [ ] A single task finishes on the same model, or shows a clear warning if the model changes.
- [ ] `npm test` passes, and every scenario in `SMOKE-TESTS.md` passes.
- [ ] I used it for a full week on a real Angular project, with no problem that forced me to fix the code by hand.

**Tag order:** `v0.1-baseline`, then `v0.2-core`, then `v0.3-tools`, then `v0.4-ui`, and finally `v1.0`.
