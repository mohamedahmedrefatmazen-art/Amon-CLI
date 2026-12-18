import chalk from "chalk";
import { setPlanPending } from "./planState.js";

export async function proposePlan({ plan }) {
    setPlanPending(true);
    console.log(chalk.cyan(`\n📋 Plan proposed — until approved by the user .\n`));
    return (
        `Plan proposed. You may now ONLY use read-only tools until the user explicitly approves or requests ` +
        `changes. Present the plan clearly, then wait for their reply. Once they respond, call exit_plan_mode ` +
        `with your judgment of whether they approved.`
    );
}

export async function exitPlanModeTool({ approved, reason }) {
    if (approved) {
        setPlanPending(false);
        console.log(chalk.green(`\n Plan approved — processing in creating the plan.\n`));
        return `Plan approved. You now have full tool access again. Proceed with executing the approved plan.`;
    } else {
        // stay in plan mode — don't change setPlanPending, it's already true
        console.log(chalk.yellow(`\n Plan not approved — staying in plan mode.\n`));
        return `The user did not approve yet (reason: ${reason || "unspecified"}). Revise the plan based on ` +
            `their feedback and present it again — do NOT call exit_plan_mode until they clearly approve.`;
    }
}