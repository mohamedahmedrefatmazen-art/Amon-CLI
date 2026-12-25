import chalk from "chalk";
import { AmonKernel } from "../kernel/engine.js";
import dotenv from 'dotenv';
import { createChatCompletionWithFallback } from "./aiClient.js";
dotenv.config()

let abortController = new AbortController();

export function getAbortSignal() {
    return abortController.signal;
}

export function abortAgent() {
    abortController.abort();
    abortController = new AbortController();
}

// Default behavior = exactly what you have today, so the plain CLI keeps working unchanged
function defaultLogger(entry) {
    const colorMap = { tool: chalk.green, error: chalk.red, warning: chalk.yellow, system: chalk.cyan };
    const colorFn = colorMap[entry.role] || chalk.white;
    console.log(colorFn(entry.text));
}

export async function runMyAgent(messages, onLog=defaultLogger, maxIterations = 50) {
    const kernel = new AmonKernel();
    kernel.messages = messages; // Bridge the existing messages
    
    // We run the kernel's process.
    // Note: This is a simplified bridge. The kernel currently assumes 
    // it starts from the user prompt and manages its own loop. 
    // For now, we will adapt it to process the existing 'messages'.
    
    try {
        // This is a bridge. A more robust implementation 
        // would involve migrating the kernel loop entirely.
        const response = await kernel.run(messages[messages.length - 1].content, { signal: getAbortSignal() });
        return response;
    } catch (error) {
        onLog({ role: 'error', text: `Error in Kernel: ${error.message}` });
        return `Error in Kernel: ${error.message}`;
    }
}

export async function generatePlanForAgent(messages) {
    const planningMessages = [
        ...messages,
        {
            role: "user",
            content: "[SYSTEM INSTRUCTION: Do NOT call any tools or generate code. Provide a concise, clear 2-4 bullet point plan summarizing what actions and tools you will take to accomplish the user's request.]"
        }
    ];

    const response = await createChatCompletionWithFallback({
        messages: planningMessages,
        tools: []
    });

    return response.choices[0]?.message?.content || "No plan generated.";
}
