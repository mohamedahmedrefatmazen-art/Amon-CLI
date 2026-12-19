#!/usr/bin/env node
import dotenv from 'dotenv';
dotenv.config();
import { getBlueprintPrompt, SYSTEM_INSTRUCTION } from './ai/prompts.js';
import { getCurrentProjectPath, loadSession, archiveCurrentSession } from './services/file-executer.js';
import chalk from 'chalk';
import ora from 'ora';
import boxen from 'boxen';
import { LoadNCRfile } from './services/NCR-service.js';
import { rl } from './services/aiClient.js'
import { loadPRDFromArgs, extractUserStories } from './services/PRD-service.js';
import { startSkipListener, stopSkipListener } from './services/Skip-service.js';
import { checkAndWarnAboutMissingKeys } from './services/check-key.js';
import { launchInkUI } from './ink-main.js';
import { checkKeyExpiry } from './services/agentAge.js';
import { AmonKernel } from './kernel/engine.js';

const askQuestion = (query) => new Promise((resolve) => rl.question(query, resolve));

function parseUserStorySelection(input, stories) {
    if (input.trim().toLowerCase() === 'all') {
        return stories;
    }
    return input
        .split(',')
        .map(s => s.trim())
        .map(s => parseInt(s, 10))
        .filter(n => !isNaN(n) && n >= 1 && n <= stories.length)
        .map(n => stories[n - 1]);
}

// handle prd file work flow
async function handlePRDWorkFlow(kernel) {
    const prdContent = await loadPRDFromArgs();
    if (!prdContent) return false;
    const spinner = ora('Extracting user stories from PRD...').start();
    startSkipListener();
    const userStories = await extractUserStories(prdContent);
    stopSkipListener()
    spinner.stop();
    if (!userStories) {
        console.log(chalk.red('Could not extract user stories — falling back to normal mode.'));
        return false;
    }

    // Print each story clearly
    for (const story of userStories) {
        console.log(boxen(chalk.green.bold(story.title), {
            padding: 1,
            margin: 1,
            borderStyle: 'round',
            borderColor: 'blue',
        }));
        console.log(chalk.yellow(`\n story description: \n-> ${story.description}`));
        console.log(chalk.yellow(`  Acceptance Criteria:\n${story.acceptanceCriteria.map(c => `    - ${c}`).join('\n')}`));
    }
    
    const input = await askQuestion(boxen(
        chalk.yellow(
            'Enter the number(s) of the stories you want to build (e.g., \"1,2,4\") or type \"all\" for all stories:'
        ),
        { padding: 1, margin: 1, borderStyle: 'round', borderColor: 'yellow' }
    ));
    const orderedStories = parseUserStorySelection(input, userStories);
    if (!orderedStories || orderedStories.length === 0) {
        console.log(chalk.yellow('No valid stories selected — falling back to normal mode.'));
        return false;
    }

    for (const [idx, story] of orderedStories.entries()) {
        console.log(chalk.cyan(`\nBuilding story ${idx + 1} of ${orderedStories.length}: ${story.title}`));
        const storyDetails = `Title: ${story.title}\nDescription: ${story.description}\nAcceptance Criteria:\n${story.acceptanceCriteria.map(c => `- ${c}`).join('\n')}`;
        const storyPrompt = idx === 0
            ? getBlueprintPrompt(storyDetails)
            : `Implement this additional feature:\n${storyDetails}`;
        
        // Push the story prompt into the kernel messages for UI context
        kernel.messages.push({ role: 'user', content: storyPrompt });
        
        const spinner = ora(`Building: ${story.title}`).start();
        const answer = await kernel.run(storyPrompt);
        spinner.stop();
        console.log(chalk.magenta.bold('Agent:'), chalk.green(answer));
    }
    return true;
}

async function main() {
    checkKeyExpiry();
    await checkAndWarnAboutMissingKeys();
    
    // Initialize Kernel
    const kernel = new AmonKernel();
    
    // Load existing messages if any
    const priorMessages = await loadSession();
    if (priorMessages.length > 0) {
        kernel.messages = priorMessages;
    }

    // Was a file explicitly provided THIS run?
    const prdRequested = process.argv.includes('--prd');
    const ncrRequested = !!process.argv[2] && !prdRequested; 
    
    if (prdRequested || ncrRequested) {
        await archiveCurrentSession(); 
        kernel.messages = [{ role: 'system', content: SYSTEM_INSTRUCTION }];
    }

    // Check for PRD/NCR flow
    const handledByPRD = prdRequested ? await handlePRDWorkFlow(kernel) : false;
    const ncrContent = (!handledByPRD && ncrRequested) ? await LoadNCRfile() : null;
    
    if (ncrContent) {
        const content = getBlueprintPrompt(ncrContent)
        const spinner = ora('Building project from NCR file...').start();
        startSkipListener();
        try {
            const finalAnswer = await kernel.run(content);
            stopSkipListener();
            spinner.stop();
            console.log('\n' + chalk.magenta.bold('Agent:'), chalk.green(finalAnswer));
        } catch (error) {
            stopSkipListener();
            spinner.stop();
            console.log('\n' + chalk.red(`Model error, choose another one please`));
        }
    }
    
    // If handled by PRD or NCR, messages are already updated, just launch UI
    if (handledByPRD || ncrContent) {
        // No-op for interactive loop, just pass messages
    }
    
    rl.close();
    process.stdin.resume();
    
    // Pass kernel messages to UI
    launchInkUI(kernel.messages);
}

main()