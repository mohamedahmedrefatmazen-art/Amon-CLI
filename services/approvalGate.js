import inquirer from 'inquirer';
import chalk from 'chalk';

let approvalHandler;
let acceptAllFiles = false;

export function resetTaskApproval() { acceptAllFiles = false; }
export function acceptAllFileApprovals() { acceptAllFiles = true; }

export function setApprovalHandler(handler) {
  approvalHandler = handler;
}

export async function requestApproval(actionDescription, { signal, diff } = {}) {
  if (signal?.aborted) return false;
  if (diff && acceptAllFiles) {
    if (!approvalHandler) console.log(`Auto-accepted: ${actionDescription}`);
    return true;
  }
  try {
    if (!approvalHandler) return await promptApproval(actionDescription, signal, diff);
    if (!signal) return diff ? approvalHandler(actionDescription, { diff }) : approvalHandler(actionDescription);

    const { promise, resolve } = Promise.withResolvers();
    const stop = () => resolve(false);
    signal.addEventListener('abort', stop, { once: true });
    try {
      return await Promise.race([promise, approvalHandler(actionDescription, { signal, ...(diff ? { diff } : {}) })]);
    } finally {
      signal.removeEventListener('abort', stop);
    }
  } catch (error) {
    if (signal?.aborted || error.name === 'AbortPromptError') return false;
    throw error;
  }
}

async function promptApproval(actionDescription, signal, diff) {

  console.log(chalk.yellow(`\nProposed Action: ${actionDescription}`));
  for (const line of diff ?? []) console.log(line.type === 'add' ? chalk.green(`+ ${line.text}`) : line.type === 'del' ? chalk.red(`- ${line.text}`) : line.type === 'hunk' ? chalk.cyan(line.text) : chalk.gray(`  ${line.text}`));

  // Inquirer takes signal in module options. The prompt's second argument is answers.
  const prompt = signal ? inquirer.createPromptModule({ signal }) : inquirer.prompt;
  const { decision } = await prompt([
    {
      type: 'rawlist',
      name: 'decision',
      message: 'Do you want to proceed?',
      choices: [
        'Accept',
        'Accept all in this task',
        'Refuse'
      ]
    }
  ]);

  if (signal?.aborted) return false;
  if (decision === 'Accept') {
    console.log(chalk.green('Action accepted.'));
    return true;
  } else {
    if (decision === 'Accept all in this task') { acceptAllFiles = true; return true; }
    console.log(chalk.red('Action refused.'));
    return false;
  }
}
