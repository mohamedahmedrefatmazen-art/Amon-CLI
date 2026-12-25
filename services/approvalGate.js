import inquirer from 'inquirer';
import chalk from 'chalk';

let approvalHandler;

export function setApprovalHandler(handler) {
  approvalHandler = handler;
}

export async function requestApproval(actionDescription) {
  if (approvalHandler) return approvalHandler(actionDescription);

  console.log(chalk.yellow(`\nProposed Action: ${actionDescription}`));

  const { decision } = await inquirer.prompt([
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

  if (decision === 'Accept') {
    console.log(chalk.green('Action accepted.'));
    return true;
  } else {
    console.log(chalk.red('Action refused.'));
    return false;
  }
}
