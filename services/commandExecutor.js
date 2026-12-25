import { exec, spawnSync } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { PROJECT_ROOT } from "../config.js";
import { requestApproval } from "./approvalGate.js";

const execPromise = promisify(exec);
const cancelled = "Command cancelled by user.";
export async function executeCommand({ command, cwd }, { signal } = {}) {
  if (signal?.aborted) return cancelled;
  const approved = await requestApproval(`Execute shell command: "${command}"`, { signal });
  if (signal?.aborted) return cancelled;
  if (!approved) {
    return "Action refused by user.";
  }

  let child;
  // On Windows exec kills cmd.exe alone. Stop its tree before exec kills the shell.
  const stopTree = () => {
    if (child?.pid && child.exitCode === null) {
      spawnSync(path.join(process.env.SystemRoot, "System32", "taskkill.exe"), ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, timeout: 1000 });
    }
  };
  if (process.platform === "win32") signal?.addEventListener("abort", stopTree, { once: true });
  try {
    const targetDirectory = cwd ? path.resolve(PROJECT_ROOT, cwd) : PROJECT_ROOT;
    console.log(`Executing Shell Command: "${command}" in ${targetDirectory}...`);

    const running = execPromise(command, {
      signal,
      cwd: targetDirectory,
      timeout: 180000,
      env: { ...process.env },
      shell: true,
    });

    child = running.child;
    const { stdout, stderr } = await running;
    if (signal?.aborted) return cancelled;
    console.log(`Command Finished Successfully.`);
    return `Command executed successfully:\nSTDOUT:\n${stdout}\n${stderr ? `STDERR:\n${stderr}` : ""}`;
  } catch (error) {
    if (signal?.aborted || error.name === "AbortError") return cancelled;
    console.error(`Command Failed, please try again`);
    return `Command failed with error: ${error.message}\nSTDOUT: ${error.stdout || ""}\nSTDERR: ${error.stderr || ""}`;
  } finally {
    signal?.removeEventListener("abort", stopTree);
  }
}
