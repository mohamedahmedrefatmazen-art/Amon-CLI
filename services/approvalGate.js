import inquirer from 'inquirer';
import chalk from 'chalk';

let approvalHandler;

export function setApprovalHandler(handler) {
  approvalHandler = handler;
}

export async function requestApproval(actionDescription, { signal } = {}) {
  if (signal?.aborted) return false;
  try {
    if (!approvalHandler) return await promptApproval(actionDescription, signal);
    if (!signal) return approvalHandler(actionDescription);

    const { promise, resolve } = Promise.withResolvers();
    const stop = () => resolve(false);
    signal.addEventListener('abort', stop, { once: true });
    try {
      return await Promise.race([promise, approvalHandler(actionDescription, { signal })]);
    } finally {
      signal.removeEventListener('abort', stop);
    }
  } catch (error) {
    if (signal?.aborted || error.name === 'AbortPromptError') return false;
    throw error;
  }
}

async function promptApproval(actionDescription, signal) {

  console.log(chalk.yellow(`\nProposed Action: ${actionDescription}`));

  // Inquirer takes signal in module options. The prompt's second argument is answers.
  const prompt = signal ? inquirer.createPromptModule({ signal }) : inquirer.prompt;
  const { decision } = await prompt([
    {
      type: 'rawlist',
      name: 'decision',
      message: 'Do you want to proceed?',
      choices: [
        'Accept',
        'Refuse'
      ]
    }
  ]);

  if (signal?.aborted) return false;
  if (decision === 'Accept') {
    console.log(chalk.green('Action accepted.'));
    return true;
  } else {
    console.log(chalk.red('Action refused.'));
    return false;
  }
}
