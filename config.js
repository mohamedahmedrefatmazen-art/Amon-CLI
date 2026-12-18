// import path from 'node:path';
// import { fileURLToPath } from 'node:url';

// const __dirname = path.dirname(fileURLToPath(import.meta.url));

// // All generated projects live inside this one folder, regardless of
// // where `node server.js` is actually run from.
// export const WORKSPACE_ROOT = path.join(__dirname, 'workspace');
// handle the workspace to be located inside teh cmd like real agent
import path from 'node:path';
import os from 'node:os';
// Generated projects always build into wherever the user is RUNNING the
// CLI from (process.cwd()) — never inside this package's own installed
// location. This is what makes a globally-installed CLI work correctly
// for any user, in any folder, the same way `npm init` or
// `create-react-app` do.
export const PROJECT_ROOT = process.cwd()
export const APP_DATA_DIR = path.join(os.homedir(), '.amon-cli')