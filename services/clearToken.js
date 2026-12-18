// services/clearCommand.js
import chalk from "chalk";
import { clearConfig } from "./config-service.js";
import fs from "node:fs/promises";
import path from "node:path";
import { APP_DATA_DIR } from "../config.js";

export async function handleClearCommand() {
    console.log(chalk.yellow("Clearing Tokens & API keys..."));
    clearConfig();
    try {
        const sessionFile = path.join(APP_DATA_DIR, ".session.json");
        await fs.unlink(sessionFile);
    } catch (error) {
        if (error.code !== "ENOENT") {
            console.log(chalk.yellow(`Could not remove session file: ${error.message}`));
        }
    }
    console.log(chalk.green("Cleared. Run the CLI again to set up your fresh Tokens & API keys."));
    process.exit(0);
}

// delete memory
// export async function ClearMemory() {
//     try {
//         const data = await parseFile("./messages.json");
        
//         // Find the last 'error' entry
//         const lastErrorIndex = data.findLastIndex(entry => entry.role === "error");
        
//         if (lastErrorIndex !== -1) {
//             // Remove everything from the last error to the end
//             data.splice(lastErrorIndex);
            
//             // Save back to file
//             await fs.writeFile("./messages.json", JSON.stringify(data, null, 2), "utf-8");
//             console.log(chalk.green(`Cleared memory up to last error at index ${lastErrorIndex}.`));
//         } else {
//             console.log(chalk.yellow("No error found in memory. Keeping everything."));
//         }
//     } catch (err) {
//         console.error(chalk.red("Failed to clear memory:"), err);
//     }
// }