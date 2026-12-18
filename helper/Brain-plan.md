# Brain System Documentation

## Architecture
The "Brain" system is a centralized persistent storage for Figma DGA component specifications. Instead of reading individual `.md` files in `dga-standard/` on every run, the Amon agent now uses `helper/brain.js` to manage a persistent JSON cache in `dga-standard/COMPONENT_MAPPING.json`.

## Components
- `helper/brain.js`: Contains logic to `saveComponent`, `getComponent`, and `getAllComponents`.
- `dga-standard/COMPONENT_MAPPING.json`: The physical storage file.

## Workflow
1.  **Cache**: `services/dgaCache.js` fetches data from Figma and calls `brain.saveComponent()` to store it in the JSON file.
2.  **Retrieve**: `services/dgaApply.js` calls `brain.getComponent()` to retrieve specs instantly without file I/O overhead.

## Benefit
Drastically reduces token consumption and improves performance by minimizing file system reads during agent execution.
