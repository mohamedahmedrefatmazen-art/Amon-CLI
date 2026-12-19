# Orca Orchestration --- Command Reference & Prompt Library

Version: 1.0 \| 8 December 2026

A project-independent, agent-independent handbook for Orca ADE. Use with or without SDD (Specification-Driven Development). This is a working reference, not official Orca documentation.

## 1. Quick start

Place this file in your project documentation directory. Ask your agent to read it and load the current native Orca orchestration skill. Choose only the modules needed for your objective. Do not assume that a model, CLI, permission or feature is installed.

``` text
Read ORCA_ORCHESTRATION_PROMPTS.md and load Orca's native orchestration skill.
Use P01 (Master Coordinator), P03 (Task Planning), P04 (Dependencies),
P05 (Parallel Execution), and P09 (Review & Testing).
Objective: [insert user story or objective]
Mode: [read-only / implementation]
Approval boundaries: [insert boundaries]
Respect existing SDD documents if present.
```

## 2. Evidence and operating rules

-   **Observed:** In the reported local exercise, tasks with dependencies became ready after prerequisites completed; two independent workers overlapped; review became ready after both finished; creating a gate blocked a ready task and resolving it with Approve restored readiness.
-   **Documented:** Syntax and communication behavior below come from the supplied CLI help. Live ask/reply resumption has not yet been tested.
-   **Unverified:** Hard rejection of direct dispatch of blocked tasks, rejection-resolution semantics, role-specific approval enforcement, and advanced recovery/autonomy behavior. Never rely on these as security guarantees.
-   The first Copilot launch failed because its CLI was unavailable. Placeholder briefs caused workers to finish without useful analysis. Always verify availability and provide substantive specifications.
-   A completed worker is not proof of correctness. Independently validate deliverables.
-   Commands are examples; replace angle-bracket placeholders with actual IDs. Use the correct environment and caller identity. Never invent handles or reuse example IDs across runs.

## 3. CLI command reference

### 3.1 Discovery and environment

``` bash
orca status --json
orca orchestration --help
orca orchestration <command> --help
```

Common flags where supported: `--environment local`, `--environment <selector>`, `--pairing-code <code>`, `--json`, `--full`, `--from <handle>`. Use the installed help for each command. Do not mix local and remote identifiers. Never expose pairing codes or capability tokens.

### 3.2 Runs

  Command         Purpose
  --------------- -----------------------------
  `run-create`    Create a run
  `run-use`       Bind/select an existing run
  `run-current`   Inspect current run
  `run-list`      List runs
  `run-show`      Inspect a run

Exact flags were not captured for these commands; inspect `--help` before invocation. Prefer an existing run when continuing work.

### 3.3 Tasks and dependencies

``` bash
orca orchestration task-create --task-title "Requirements" --spec "Read requirements and report gaps. No edits." --run <run_id> --json
orca orchestration task-create --task-title "Architecture" --spec "Analyze boundaries and risks; report recommendations." --deps '["<requirements_task_id>"]' --run <run_id> --json
orca orchestration task-list --environment local --run <run_id>
orca orchestration task-list --run <run_id> --ready
orca orchestration task-update --help
```

`task-create` requires `--spec <text>` or `--spec-file <path|->`. Other documented flags: `--task-title`, `--display-name`, `--deps <json_array>`, `--parent <task_id>`, `--run`, `--from`, `--retry-request`, `--json`, `--full`. Parent is a hierarchy relationship; dependencies describe prerequisites. Do not substitute one for the other. PowerShell/native executable quoting may strip JSON quotes; verify the stored graph after creation.

`task-update` changes task information; inspect its help for exact status and note flags. The supplied communication help mentions `task-update --note` for progress.

### 3.4 Workers and dispatches

  Command              Purpose / intended use
  -------------------- ---------------------------------------------------
  `worker-start`       Start a worker for a ready task
  `worker-show`        Inspect a worker
  `worker-read`        Read worker output
  `worker-list`        List workers
  `worker-stop`        Stop a worker
  `worker-abandon`     Abandon a worker attempt
  `worker-release`     Release a worker
  `worker-keep-open`   Keep a worker open
  `dispatch`           Dispatch-related operation
  `dispatch-show`      Inspect dispatch
  `request-show`       Inspect request
  `deny`               Deny a request
  `brief`              Inspect briefing-related functionality
  `reset`              Reset orchestration state; potentially disruptive

These names were listed by installed help, but their full contracts were not captured. Run `orca orchestration <command> --help` before use; descriptions are orientation, not verified lifecycle semantics. `coordinator-start` and `coordinator-stop` were reported retired; load the current skill instead. Never reset, abandon, release or stop active work without checking consequences and authorization.

### 3.5 Decision gates

``` bash
orca orchestration gate-create --task <task_id> --question "Does the owner approve proceeding?" --options '["Approve","Request changes","Reject"]' --json
orca orchestration gate-list --run <run_id> --json
orca orchestration gate-list --task <task_id> --full
orca orchestration gate-resolve --id <gate_id> --resolution "Approve" --json
```

Create requires task and question; options are optional JSON. Resolve requires gate ID (not task ID) and resolution text. List supports `--task`, `--status`, `--run`. A named run can be inspected without binding. Resolve only after explicit authorization. A resolved gate is not necessarily an approved decision; read the resolution and respect rejection or requested changes even if the task becomes ready.

### 3.6 Communication

``` bash
orca orchestration send --to dispatch:<dispatch_id> --subject "Scope clarification" --body "Use static analysis only." --type question
orca orchestration send --to run:<run_id> --subject "Blocker" --body "Required input is missing." --type escalation
orca orchestration send --to "@all" --subject "Updated constraint" --body "Do not edit shared contracts." --type handoff
orca orchestration ask --question "Should runtime testing be included?"
orca orchestration ask --question "Which option?" --options "Static,Runtime" --wait --timeout-ms 600000
orca orchestration ask --resume <message_id> --timeout-ms 600000
orca orchestration reply --id <message_id> --body "Static analysis only."
orca orchestration inbox --run <run_id> --limit 30 --full
orca orchestration inbox --terminal run:<run_id> --full
orca orchestration inbox --terminal dispatch:<dispatch_id> --full
orca orchestration check --peek --json
orca orchestration check --all --json
orca orchestration check --wait --timeout-ms 600000 --json
```

**send:** subject required; body or body-file optional. Recipient defaults to coordinator for workers. Targets include `run:<id>`, `dispatch:<id>`, `bot:<name>`, terminal/session handles, `@all`, `@idle`, `@codex`, `@worktree:<id>`. Run groups exclude their owning coordinator. Quote group addresses in PowerShell. Types: status, dispatch, worker_done, merge_ready, escalation, handoff, decision_gate, question. Priority: normal/high/urgent. Other supported flags: `--thread-id`, `--for <message_id>` (link a directed worker question), `--task-id`, `--dispatch-id`, `--outcome`, `--files-modified`, `--report-path`, `--phase`, `--payload`, `--retry-request`, `--run`, `--from`, `--json`, `--full`.

Default delivery is queued. `--delivery immediate` refuses busy, held or settled local workers; `--interrupt` attempts to interrupt where supported, otherwise delivers normal mail. Use interruption sparingly. Status does not wake agents; use task notes for progress and reply for an outstanding question. Long bodies: `--body-file <path|->`.

Bot/remote routing: `--chat <id|new>`, `--item <n>`, repeatable `--file <path>` for supported bot item messages, `--on <server>` or `--on-client <computer>` for paired messaging. Do not combine `--on` with `--environment`. Read installed help before cross-server or bot use; permissions and item/chat restrictions apply.

**ask:** Active worker asks, ends its turn, and is documented to wake on answer. `--wait` and `--resume` block; timeout leaves question pending. Timeout range 1--1,800,000 ms, default 600,000. Options are CSV, unlike gate options.

**reply:** Use original message ID, body or body-file; remote replies route back automatically. Answer the actual question, not a generic acknowledgement.

**inbox:** Inspect history without consuming mail. `--run` includes worker mail; `--terminal run:<id>` limits to coordinator. `--full` avoids body preview truncation.

**check:** Default consumes oldest unread FIFO batch and marks handled. Only intended agent should consume. Passive monitoring uses `--peek` (including `--peek --wait`) or inbox, never `--ack`. `--all` reads recent messages without marking read. `--types` is a wake condition with `--wait`, not a filter on returned consuming batches; peek/all can filter rows. `--ack` is for older behavior; current consuming checks need no ack. Use `--retry-request` to recover a lost response when available. Keepalive lines are not task progress.

### 3.7 Completion reporting

From the actual dispatched worker pane, using its correct identity:

``` bash
orca orchestration send --subject "Review complete" --type worker_done --task-id <task_id> --dispatch-id <dispatch_id> --outcome succeeded --body "Reviewed scope; findings and limitations follow."
```

`worker_done` requires succeeded or failed, is exact-dispatch and cannot target groups. A worker that finds bugs can still succeed at reviewing; failed means unable to finish. A message from a finished worker does not change its finished task. Do not impersonate a worker or fabricate completion. Prefer structured flags over raw JSON payloads.

## 4. Reusable prompt modules

Copy a module or ask the agent to apply it by ID. Fill in objective, constraints and authorization. These are proposed operating policies, not additional Orca features.

### P01 --- Master Coordinator

``` text
Load the installed Orca orchestration skill and act as coordinator for [objective].
Inspect the project, current run, available agents and CLI contracts. Reuse the
existing run when appropriate. Plan tasks, assign clear scopes, define dependencies,
verify readiness before dispatch, supervise workers and validate their deliverables.
Use native Orca operations, not simulated chat delegation. Keep a single source of
truth for task state. Respect owner decisions, permissions and project constraints.
Do not resolve human gates or expand scope without authorization. Report blockers,
assumptions, evidence, changed files, tests and remaining decisions.
```

### P02 --- Read-only project analysis

``` text
Use Orca workers to independently analyze requirements and architecture for [objective].
Read existing documents and code; identify inconsistencies, risks, dependencies,
unknowns and recommendations. Separate observed facts from hypotheses. Do not edit
files, install packages, run mutating commands or start implementation. Present findings.
```

### P03 --- Task planning

``` text
Translate [objective] into small, verifiable tasks. Each task must include context,
inputs, scope, exclusions, allowed files, deliverables, acceptance criteria, validation
and escalation rules. Assign responsibilities and dependencies. Avoid placeholder
briefs. Inspect the stored task graph and present the plan before dispatch if required.
```

### P04 --- Dependencies (DAG)

``` text
Create native task dependencies for [objective]. Use a directed acyclic graph; identify
independent branches and join tasks. Verify stored dependencies and the ready list.
Dispatch only ready, authorized tasks. Do not bypass gates or assume direct blocked
dispatch is technically impossible. Recheck readiness after each completion.
```

### P05 --- Parallel execution

``` text
Dispatch independent ready tasks in parallel using available compatible agents.
Provide each worker its own complete brief and shared contract context. Assign
non-overlapping write ownership or separate worktrees for implementation. For
read-only work, prohibit edits. Record task/dispatch IDs and actual execution times.
Supervise independently; do not start dependent review until all prerequisites finish.
```

### P06 --- Decision gates

``` text
Create native gates before [approval-sensitive tasks]. Record the question, options
and responsible human. Verify pending gates block readiness. Present the decision
with evidence and tradeoffs. Resolve only after explicit human authorization and
record the exact decision. Recheck readiness; never treat Reject or Request changes
as approval even if Orca marks the task ready. Stop at unresolved approvals.
```

### P07 --- Worker communication

``` text
Use native ask/reply for clarification, targeted send for instructions, handoff for
responsibility transfer and escalation for blockers. Workers must end their turn
when awaiting asynchronous answers, following the installed skill. Use inbox or
check --peek for passive observation. Reply to the original message ID. Do not use
status messages as wake signals. Record important decisions and communicate changed
contracts to affected workers. Prefer queued delivery; interrupt only when justified.
```

### P08 --- Failure and recovery

``` text
If a worker fails, inspect task, dispatch, request and worker output before retrying.
Classify the cause: unavailable CLI, missing permission, inadequate brief, dependency,
timeout or implementation issue. Preserve evidence and existing successful work.
Check installed recovery commands and current state; do not blindly reset or duplicate
tasks. Retry or reassign only with authorization and a corrected brief. Verify that
old attempts cannot conflict with the new attempt. Escalate unresolved blockers.
```

### P09 --- Independent review and testing

``` text
Assign a separate review worker after implementation prerequisites complete. Provide
acceptance criteria, diffs, contracts and test scope. Reviewer must not silently fix
implementation. Report findings by severity with evidence, reproduction steps where
applicable, tests actually run and untested areas. Distinguish completed review from
passing tests. Send fixes back to implementation owners; re-review before acceptance.
```

### P10 --- SDD integration

``` text
Inspect the project's actual SDD tooling and documents (constitution, specification,
plan, tasks and decisions where present). Respect their authority and approval status.
Map tasks and acceptance criteria to approved requirements. Identify conflicts or
unratified documents; do not silently rewrite or override them. Use the installed SDD
workflow when authorized. Do not assume Spec Kit or any particular command exists.
```

### P11 --- Bounded autonomous execution

``` text
Coordinate [objective] within these authorized boundaries: [scope, budget, files,
commands, approval gates]. Execute ready tasks, supervise workers, validate results,
and continue without unnecessary questions only inside those boundaries. Stop for
material ambiguity, destructive actions, new dependencies, security-sensitive changes,
external publication or owner decisions. Report final evidence and unresolved risks.
```

### P12 --- Implementation and integration

``` text
Implement the approved user story [story] using Orca orchestration. Establish shared
interfaces first, assign frontend/backend/design/test ownership, and isolate conflicting
writes. Follow repository conventions and SDD requirements. Workers report diffs and
test results. Integrate only after independent review and authorized merge; never
commit, push, deploy or change shared infrastructure unless explicitly authorized.
```

## 5. Practical recipes

  ---------------------------------------------------------------------------------------------
  Objective                                     Modules
  --------------------------------------------- -----------------------------------------------
  Analyze an existing project without changes   P01 + P02 + P03 + P05 + P09

  Implement a user story                        P01 + P03 + P04 + P05 + P12 + P09

  SDD feature delivery                          P01 + P10 + P03 + P04 + P06 + P12 + P09

  Recover a blocked run                         P01 + P07 + P08

  Coordinate a full-stack team                  P01 + P03 + P04 + P05 + P06 + P07 + P12 + P09

  Bounded autonomous development                P01 + P10 (if applicable) + P11 + P09
  ---------------------------------------------------------------------------------------------

Example graph:

``` mermaid
graph TD
 A[Requirements] --> B[Architecture]
 B --> C[Frontend]
 B --> D[Backend]
 C --> E[Review and validation]
 D --> E
```

A pending decision gate can block E even when C and D complete. Verify gate state and the actual recorded decision before dispatch.

## 6. Task brief template

``` text
Title:
Objective:
Relevant requirements and decisions:
Inputs / prerequisite task results:
Scope and exclusions:
Allowed files / worktree / permissions:
Deliverables:
Acceptance criteria:
Validation commands (if authorized):
Communication and escalation rules:
Completion report: outcome, evidence, changed files, tests, limitations.
```

## 7. Coordinator final report template

``` text
Run ID:
Objective and authorization:
Task IDs / dependencies / final states:
Worker and dispatch IDs:
Deliverables and evidence:
Files modified:
Tests run and actual results:
Decisions and gates:
Failures, retries and unresolved blockers:
Remaining risks and next recommended action:
```

## 8. Maintenance checklist

Before using on a new Orca version, reload the installed skill, inspect command help, verify environment and agent availability, and update this reference. Do not copy runtime IDs from an old run. Remaining exercises: live ask/reply resumption, rejection semantics, recovery commands, bounded autonomous execution and independent review. The command inventory covers the orchestration commands surfaced in the supplied help, not every Orca ADE command or every possible version-specific flag.

## 9. Project pack: Amon CLI

This section applies the modules above to the Amon CLI project. Sections 1–8 stay generic; everything Amon-specific lives here. The source plan is the "Amon CLI Development Plan" doc (Phases 0–4).

### 9.1 Project context (give this to every worker)

``` text
Project: Amon CLI, a multi-model AI coding agent for the terminal.
Stack: Node.js, ES modules ("type": "module"), Ink (React) UI, no TypeScript.
Entry point: server.js -> launchInkUI() in ink-main.js.
Agent loop: kernel/engine.js (AmonKernel.run). Tools: kernel/registry.js (getTools).
Model calls: services/aiClient.js (createChatCompletionWithFallback, pruneContext),
  adapters in services/anthropicAdapter.js and services/geminiAdapter.js.
File and command tools: services/file-executer.js, services/commandExecutor.js,
  services/approvalGate.js (inquirer prompt).
Tool schemas (currently unused by the engine): ai/schemas.js.
Platform: Windows, PowerShell. Owner: Mohammed.
```

### 9.2 Global constraints (all phases)

``` text
- Never read, print, copy or commit .env, apis.txt, or any API key or token.
- No new runtime dependency without an owner gate. Dev tools built into Node
  (node:test, node:assert) are allowed.
- Never commit, push, merge, tag or delete branches unless the task brief says so
  AND the owner approved it through a gate.
- Only edit the files listed in the task's "Allowed files". If another file must
  change, stop and use ask; do not edit it.
- One task = one focused change. Do not refactor, rename or reformat code outside scope.
- Report the exact commands you ran and their real output. Never claim a test
  passed without running it.
```

### 9.3 Known pitfalls in this codebase (give this to every worker that writes tests)

``` text
- services/aiClient.js creates a readline interface on process.stdin at import time.
  Importing it in a test can keep the process open. Close it in teardown
  (import { rl } and call rl.close()) or run that test with a timeout.
- kernel/registry.js calls initMcp() at import time and constructs DgaEngine.
  initMcp only connects when GITHUB_MCP_TOKEN is set: make sure it is unset in tests.
- services/file-executer.js captures process.cwd() into currentProjectPath at
  module load, and config.js sets PROJECT_ROOT = process.cwd(). Tests must chdir
  into a temporary folder BEFORE importing these modules.
- services/approvalGate.js opens an interactive inquirer prompt. Tests must never
  wait on it. Use node:test module mocking (Node 22+, flag
  --experimental-test-module-mocks) to stub requestApproval. If mocking is not
  possible without changing source code, STOP and ask; do not refactor in Phase 0.
- Tests use the mock provider only. No test may call a real model API.
```

### 9.4 Phase 0 kickoff prompt (coordinator)

Modules: P01 + P10 + P03 + P04 + P05 + P06 + P12 + P09.

``` text
Read ORCA_ORCHESTRATION_PROMPTS.md (sections 1-9) and load Orca's native
orchestration skill. Act as coordinator (P01) for Amon CLI Phase 0: Safety net.

Objective: add a test harness, baseline tests and manual smoke scenarios WITHOUT
changing any runtime behavior of Amon.
Mode: implementation, on branch chore/safety-net.
Workers: Codex. Coordinator: Claude.
Context and constraints: sections 9.1, 9.2 and 9.3.
Task graph and briefs: sections 9.5 and 9.6. Create the tasks exactly as given,
verify the stored dependencies (P04), dispatch ready tasks in parallel where write
ownership does not overlap (P05), and run the independent review (P09) last.
Approval boundaries: stop at gate G0 before tagging. Do not push.
Final report: section 7 template.
```

### 9.5 Phase 0 task graph

``` mermaid
graph TD
 T01[T0.1 Test harness] --> T02[T0.2 Mock provider]
 T01 --> T03[T0.3 File tool tests]
 T01 --> T04[T0.4 Command tool tests]
 T02 --> T05[T0.5 aiClient and registry tests]
 T06[T0.6 SMOKE-TESTS.md]
 T07[T0.7 Shebang]
 T03 --> T08[T0.8 Independent review]
 T04 --> T08
 T05 --> T08
 T06 --> T08
 T07 --> T08
 T08 --> G0{{G0 Owner approval}}
 G0 --> T09[T0.9 Tag v0.1-baseline]
```

| Task | Depends on | Write ownership | Can run in parallel with |
| --- | --- | --- | --- |
| T0.1 Test harness | none | `package.json` (scripts only), `tests/helpers/tmp.js`, `tests/harness.test.js` | T0.6, T0.7 |
| T0.2 Mock provider | T0.1 | `tests/helpers/mockProvider.js`, `tests/mock-provider.test.js` | T0.3, T0.4 |
| T0.3 File tool tests | T0.1 | `tests/file-executer.test.js` | T0.2, T0.4 |
| T0.4 Command tool tests | T0.1 | `tests/command-executor.test.js` | T0.2, T0.3 |
| T0.5 aiClient and registry tests | T0.2 | `tests/ai-client.test.js`, `tests/registry.test.js` | T0.3, T0.4 |
| T0.6 SMOKE-TESTS.md | none | `SMOKE-TESTS.md` | everything |
| T0.7 Shebang | none | `server.js` (line 1 only) | everything |
| T0.8 Independent review | T0.3, T0.4, T0.5, T0.6, T0.7 | none (read-only) | none |
| T0.9 Tag v0.1-baseline | G0 | git tag only | none |

Gate G0, created on T0.9: "Phase 0 review is complete. Do you approve tagging v0.1-baseline?" Options: Approve, Request changes, Reject.

### 9.6 Phase 0 task briefs

Shared by every brief below: context 9.1, constraints 9.2, pitfalls 9.3. Each worker ends with a `worker_done` report (section 3.7) listing outcome, commands run with real output, changed files and limitations.

#### T0.1 Test harness

``` text
Title: T0.1 Test harness
Objective: make `npm test` run the Node built-in test runner over tests/.
Scope: add the script; add one helper that creates and removes a temporary folder.
Exclusions: no test of Amon code yet; no new dependency; no change to any other script.
Allowed files: package.json ("scripts" field only), tests/helpers/tmp.js,
 tests/harness.test.js.
Deliverables:
 - "test": "node --test --experimental-test-module-mocks tests/"
 - tests/helpers/tmp.js exporting makeTempDir() and removeTempDir(dir).
 - one trivial test proving the runner works (tests/harness.test.js).
Acceptance criteria: `npm test` exits 0 on Windows PowerShell; the temp helper
 cleans up after itself.
Validation: npm test
Escalation: if --experimental-test-module-mocks is not supported by the installed
 Node version, report `node -v` and ask before choosing another approach.
```

#### T0.2 Mock provider

``` text
Title: T0.2 Mock provider
Objective: a fake model that lets tests drive the agent without any API key.
Inputs: T0.1 harness.
Scope: a helper that returns queued responses in the same shape
 createChatCompletionWithFallback returns today (OpenAI chat format:
 { choices: [{ message: { role, content, tool_calls? } }], usage }).
Exclusions: do not modify services/aiClient.js or any adapter.
Allowed files: tests/helpers/mockProvider.js, tests/mock-provider.test.js.
Deliverables:
 - createMockProvider(responses[]) returning an async function with the same
   signature as createChatCompletionWithFallback({ messages, tools, signal }).
 - it records every call (messages and tools received) for later assertions.
 - helpers to build a plain text reply and a tool_call reply.
 - a short usage example in a comment showing how to install it with
   mock.module('../services/aiClient.js', ...).
Acceptance criteria: the helper has its own small test proving it returns
 responses in order and records calls; it throws a clear error when the queue
 runs out.
Validation: npm test
```

#### T0.3 File tool tests

``` text
Title: T0.3 File tool tests
Objective: lock in the current behavior of the file tools before Phase 1 changes them.
Inputs: T0.1 harness (use tests/helpers/tmp.js).
Scope: services/file-executer.js -> writeFileContentToDisk and readFile.
Exclusions: no change to services/file-executer.js. Do not test createProjectSkeleton
 or modifyProjectStructure (they open an approval prompt; Phase 1 reworks them).
Allowed files: tests/file-executer.test.js.
Deliverables, passing tests for current correct behavior:
 - writeFileContentToDisk({ filePath, code }) writes the file, creating missing
   parent folders, and returns "Successfully wrote <filePath>."
 - writing again to the same path overwrites the content.
 - readFile returns the content of a file written by the test.
Deliverables, known bugs recorded with test.todo (do NOT assert the buggy result):
 - "rejects a filePath that escapes the project folder (../outside.txt)"  (Phase 1, item 1.5)
 - "returns an error when filePath or code is missing"                   (Phase 1, item 1.2)
Acceptance criteria: tests run inside a temp folder (chdir BEFORE import, see 9.3)
 and leave no files behind; npm test passes; todos appear as todo, not failures.
Validation: npm test
Escalation: if readFile's argument shape is unclear from the code, read the
 function and report what you found before guessing.
```

#### T0.4 Command tool tests

``` text
Title: T0.4 Command tool tests
Objective: lock in the current behavior of executeCommand.
Inputs: T0.1 harness.
Scope: services/commandExecutor.js -> executeCommand({ command, cwd }).
Exclusions: no change to services/commandExecutor.js or services/approvalGate.js.
Allowed files: tests/command-executor.test.js.
Deliverables:
 - requestApproval stubbed with mock.module (never a real prompt).
 - approval refused -> returns "Action refused by user." and runs nothing.
 - approval accepted -> `node -v` runs and the result starts with
   "Command executed successfully".
 - approval accepted, failing command -> result starts with "Command failed with error".
Acceptance criteria: npm test passes on Windows PowerShell; no interactive prompt
 ever appears; only harmless commands are used.
Validation: npm test
Escalation: if requestApproval cannot be stubbed without editing source, STOP and ask.
```

#### T0.5 aiClient and registry tests

``` text
Title: T0.5 aiClient and registry tests
Objective: lock in pruneContext and getTools before Phase 1 changes them.
Inputs: T0.1 harness, T0.2 mock provider.
Scope: services/aiClient.js -> pruneContext(messages, maxMessages);
 kernel/registry.js -> getTools(modes).
Exclusions: no change to source files; no real model call; GITHUB_MCP_TOKEN unset.
Allowed files: tests/ai-client.test.js, tests/registry.test.js.
Deliverables, passing tests for current correct behavior:
 - pruneContext returns the input unchanged when it is short enough.
 - pruneContext keeps the first (system) message and the most recent messages.
 - getTools(['core']) contains read_file, list_files, execute_terminal_command.
 - getTools(['core','project']) also contains write_file_content and modify_file.
 - getTools() with no argument returns the tools of all six modes.
Deliverables, known bugs recorded with test.todo:
 - "pruneContext never separates an assistant tool_call from its tool result" (Phase 1, item 1.10)
 - "every tool returned by getTools has a real JSON schema"                  (Phase 1, item 1.1)
Acceptance criteria: npm test passes and the process exits (close the readline
 interface from aiClient.js in teardown, see 9.3).
Validation: npm test
```

#### T0.6 SMOKE-TESTS.md

``` text
Title: T0.6 Manual smoke scenarios
Objective: a fixed checklist the owner runs by hand before every merge.
Scope: documentation only.
Allowed files: SMOKE-TESTS.md.
Deliverables: a table with columns Scenario | Steps | Expected | Result (baseline) |
 Result (after phase), containing exactly these 8 scenarios:
 1. Casual greeting ("how are you"): a short reply, no tool runs.
 2. New plain HTML and CSS project with no frameworks: no framework, no dependencies.
 3. Create an empty folder: the folder exists on disk afterwards.
 4. Edit one line in an existing file: only that line changes.
 5. Run `npm -v`: refuse once (nothing runs), accept once (version printed).
 6. /model: switch model; the status line shows the new model.
 7. Run with --prd sample-prd.md: user stories are extracted and listed.
 8. Stop in the middle of a task: work halts and the prompt returns.
Leave both Result columns empty; the owner fills them.
Acceptance criteria: the file renders as a readable Markdown table.
Validation: none (documentation).
```

#### T0.7 Shebang

``` text
Title: T0.7 Shebang for the amon command
Objective: make the "amon" bin work when installed globally.
Scope: add `#!/usr/bin/env node` as the first line of server.js. Nothing else.
Allowed files: server.js (line 1 only).
Acceptance criteria: `node --check server.js` exits 0; the diff is exactly one added line.
Validation: node --check server.js
Note: the owner verifies `npm link` and running `amon` by hand.
```

#### T0.8 Independent review

``` text
Title: T0.8 Independent review of Phase 0 (P09)
Objective: confirm Phase 0 changed no runtime behavior and the tests are trustworthy.
Inputs: the diffs and reports of T0.1 to T0.7.
Scope: read-only. Do not fix anything; report findings.
Checks:
 - git diff of the branch touches only the allowed files listed in 9.5.
 - the only change outside tests/ and SMOKE-TESTS.md is the shebang line and the
   "test" script in package.json.
 - npm test passes on a fresh run; record the real output and the test count.
 - no test calls a real API, opens an interactive prompt or leaves files behind.
 - known bugs are recorded as todo, not as assertions of the buggy behavior.
Deliverable: findings by severity with file and line, tests actually run,
 and what was not verified.
```

#### T0.9 Tag v0.1-baseline

``` text
Title: T0.9 Tag v0.1-baseline
Precondition: gate G0 resolved with "Approve". Any other resolution: stop.
Scope: after the owner merges chore/safety-net into main, create the local tag
 v0.1-baseline on main. Do not push; the owner pushes.
Validation: git tag --list v0.1-baseline
```

### 9.7 Phases 1–4 kickoff prompts

Run each phase only after the previous one is tagged. Before dispatching, the coordinator turns the phase's items from the plan doc into briefs with the section 6 template, adds 9.1–9.3 to each brief, and presents the task graph for approval (P03, P06).

``` text
Phase 1, Core fixes. Branch: feature/core-fixes. Tag after merge: v0.2-core.
Items: plan table 1.1 to 1.17, one task and one commit each.
Order: 1.1 -> 1.2 -> 1.3 (same file, sequential). 1.5 -> 1.6 -> 1.16 sequential
 (same file). 1.10 -> 1.11 -> 1.12 -> 1.13 sequential (same file).
 1.4, 1.8, 1.9 and 1.15 come after 1.3 (kernel/engine.js). 1.7 and 1.14 touch
 the UI and run after the engine items.
Each item turns its Phase 0 test.todo into a passing test where one exists
 (1.1, 1.2, 1.5, 1.10).
Gate before merge: SMOKE-TESTS.md is run; scenarios 2, 3, 5 and 8 must now pass,
 and scenario 4 passes or shows a clear error to the user.
```

``` text
Phase 2, Tools. Branch: feature/tools. Tag: v0.3-tools.
Items: edit_file, search, glob, read_file ranges, git_status/git_diff, git_commit,
 run_tests, modify_file -> edit_file, split system prompt.
Each new tool: schema in ai/schemas.js + implementation + test in tests/.
git_commit needs approval and never pushes.
Gate: owner confirms Amon edits one line in a large file without touching the rest.
```

``` text
Phase 3, Interface. Branch: feature/ui. Tag: v0.4-ui.
Items: streaming, markdown and syntax highlighting, live tool activity, diff
 approval, status bar, slash command menu, role names, cleanup.
Any new UI library needs an owner gate (new dependency rule, 9.2).
Gate: every SMOKE-TESTS.md scenario passes in the new UI, with no inquirer or ora
 output inside Ink.
```

``` text
Phase 4, Polish. Branch: feature/polish. Tag: v1.0.
Items: AMON.md and /init, approval modes and /mode, amon -p, model list in config,
 dependency cleanup, name fixes, package.json metadata, new README.
Removing a dependency or renaming a file needs an owner gate.
Gate: owner installs with npm install -g on a clean machine and uses it on a real project.
```
