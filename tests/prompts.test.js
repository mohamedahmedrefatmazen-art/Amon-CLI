import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MODE_INSTRUCTIONS, SYSTEM_INSTRUCTION, composeSystemPrompt, todayLine } from '../ai/prompts.js';

test('base prompt is short, generic, and names the registered tools', () => {
  assert.ok(SYSTEM_INSTRUCTION.length < 7877);
  assert.doesNotMatch(SYSTEM_INSTRUCTION, /expert with no limits|You are Amon|When first greeting|COLOR CALCULATION|DGA LIB|DGA SYSTEM ACTIVE/);
  for (const name of [
    'edit_file', 'read_file (optional offset and limit line ranges)', 'search', 'glob',
    'git_status', 'git_diff', 'git_commit', 'run_tests', 'extract_user_stories_from_file',
  ]) assert.ok(SYSTEM_INSTRUCTION.includes(name), name);
  assert.doesNotMatch(SYSTEM_INSTRUCTION, /modify_file|get_dga_component_spec/);
});

test('the composed prompt includes only the selected mode parts', () => {
  const dga = composeSystemPrompt(['dga']);
  assert.ok(dga.includes(MODE_INSTRUCTIONS.dga));
  assert.match(dga, /COLOR CALCULATION IS FORBIDDEN/);
  assert.doesNotMatch(dga, /4\. Planning: If the request requires a plan/);

  const planning = composeSystemPrompt(['planning']);
  assert.ok(planning.includes(MODE_INSTRUCTIONS.planning));
  assert.match(planning, /Do not implement until the user accepts the plan/);
  assert.doesNotMatch(planning, /COLOR CALCULATION IS FORBIDDEN|DGA LIB|FIGMA DESIGN INTEGRATION/);

  const core = composeSystemPrompt(['core']);
  assert.ok(core.includes(MODE_INSTRUCTIONS.core));
  assert.doesNotMatch(core, /COLOR CALCULATION IS FORBIDDEN|DGA LIB/);
});

test('every engine mode has a separate instruction part', () => {
  assert.deepEqual(Object.keys(MODE_INSTRUCTIONS).sort(), ['core', 'dga', 'figma', 'misc', 'planning', 'project']);
  for (const text of Object.values(MODE_INSTRUCTIONS)) assert.ok(text.trim());
  for (const mode of ['core', 'figma', 'misc', 'planning', 'project']) {
    assert.doesNotMatch(composeSystemPrompt([mode]), /COLOR CALCULATION IS FORBIDDEN|DGA LIB|DGA SYSTEM ACTIVE/, mode);
  }
});

test('the system prompt starts with today\'s date and tells the model to search for changing facts', () => {
  const now = new Date('2026-12-29T10:00:00Z');
  assert.equal(todayLine(now), "Today's date is 2026-12-29.");
  const prompt = composeSystemPrompt([], now);
  assert.ok(prompt.startsWith("Today's date is 2026-12-29.\n\n"));
  assert.match(SYSTEM_INSTRUCTION, /do not answer from memory: say you are searching online, call web_search/);
  assert.match(SYSTEM_INSTRUCTION, /'Sources:' list/);
  assert.match(SYSTEM_INSTRUCTION, /For questions about Amon's models, tools, commands, or settings, answer from the Amon information/);
  assert.match(SYSTEM_INSTRUCTION, /Do not use web_search for these questions/);
});
