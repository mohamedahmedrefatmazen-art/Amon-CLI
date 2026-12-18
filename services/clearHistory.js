import path from "node:path";
import chalk from "chalk";
import { APP_DATA_DIR } from "../config.js";
import fs from "node:fs/promises";
export async function clearHistory() {
    try {
        const sessionFile = path.join(APP_DATA_DIR, ".session.json");
        await fs.unlink(sessionFile);
        console.log(chalk.green("History cleared successfully!"));
        return
    } catch (error) {
        console.log(chalk.yellow('History already cleaned up!'))
    }
}