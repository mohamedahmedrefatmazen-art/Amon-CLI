import { exec, execFile } from "node:child_process";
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
  let resolveAbort;
  const aborted = new Promise(resolve => { resolveAbort = resolve; });
  const stopTree = () => {
    if (child?.pid && child.exitCode === null) {
      if (process.platform === "win32") {
        const systemRoot = process.env.SystemRoot || process.env.WINDIR || "C:\\Windows";
        execFile(path.join(systemRoot, "System32", "taskkill.exe"), ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, timeout: 5000 }, error => {
          if (error) child.kill();
          resolveAbort();
        });
      } else {
        child.kill("SIGKILL");
        resolveAbort();
      }
    } else {
      resolveAbort();
    }
  };
  try {
    const targetDirectory = cwd ? path.resolve(PROJECT_ROOT, cwd) : PROJECT_ROOT;
    console.log(`Executing Shell Command: "${command}" in ${targetDirectory}...`);

    const running = execPromise(command, {
      cwd: targetDirectory,
      timeout: 180000,
      env: { ...process.env },
      shell: true,
    });

    child = running.child;
    signal?.addEventListener("abort", stopTree, { once: true });
    if (signal?.aborted) stopTree();
    const outcome = await Promise.race([
      running.then(result => ({ result }), error => ({ error })),
      aborted.then(() => ({ aborted: true })),
    ]);
    if (outcome.aborted) {
      let timer;
      await Promise.race([
        running.then(() => true, () => true),
        new Promise(resolve => { timer = setTimeout(() => resolve(false), 1000); }),
      ]).finally(() => clearTimeout(timer));
      return cancelled;
    }
    if (outcome.error) throw outcome.error;
    const { stdout, stderr } = outcome.result;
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
