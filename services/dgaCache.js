import { parseFigmaUrl, figmaRequest, summarizeNode } from './figmaClient.js';
import { writeFileContentToDisk, getCurrentProjectPath } from './file-executer.js';
import { getConfig } from './config-service.js';
import { saveComponent } from '../helper/brain.js';
import chalk from 'chalk';

const STANDARD_DIR = 'dga-standard';
const GUIDE_FILE = `${STANDARD_DIR}/DGA-GUIDE.md`;


function findComponentNodes(node, found = []) {
    if (!node) return found;

    // A COMPONENT_SET is the real, top-level "component" (e.g. "Accordion").
    // Its variants are children — capture the WHOLE subtree as ONE entry
    // and do NOT recurse further, since summarizeNode already walks all
    // variant children recursively and includes them in one summary.
    if (node.type === 'COMPONENT_SET') {
        found.push(node);
        return found;
    }

    // A standalone COMPONENT (not inside a set) is also a real top-level
    // component on its own.
    if (node.type === 'COMPONENT') {
        found.push(node);
        return found;
    }

    if (Array.isArray(node.children)) {
        for (const child of node.children) {
            findComponentNodes(child, found);
        }
    }
    return found;
}

function safeFileName(name, usedNames) {
    let base = name.replace(/[^a-zA-Z0-9-_]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'component';
    let candidate = base;
    let counter = 2;
    while (usedNames.has(candidate)) {
        candidate = `${base}-${counter}`;
        counter++;
    }
    usedNames.add(candidate);
    return `${candidate}.md`;
}

export async function cacheDgaDesign({ figmaUrl }) {
    const config = getConfig();
    const token = process.env.FIGMA_ACCESS_TOKEN || config.figmaAccessToken;
    if (!token) {
        return 'Error: no Figma access token configured.';
    }

    const parsed = parseFigmaUrl(figmaUrl);
    if (!parsed) return 'Error: that doesn\'t look like a valid Figma file URL.';
    if (!parsed.nodeId) return 'Error: the URL needs a specific node selected (Copy link to selection).';

    let data;
    try {
        data = await figmaRequest(`/files/${parsed.fileKey}/nodes?ids=${parsed.nodeId}`, token);
    } catch (error) {
        return `Error fetching from Figma: ${error.message}`;
    }

    const nodeWrapper = data.nodes[parsed.nodeId];
    if (!nodeWrapper) return `Error: node ${parsed.nodeId} not found in this file.`;

    // AGGREGATION LOGIC: Summarize the entire selected node as ONE component/set.
    const componentName = nodeWrapper.document.name;
    const singularName = componentName.replace(/s$/i, '');
    const fileName = `${singularName.replace(/[^a-zA-Z0-9-_]+/g, '-').replace(/^-+|-+$/g, '')}.md`;
    const filePath = `${STANDARD_DIR}/${fileName}`;
    
    // Summarize the whole tree
    const summary = summarizeNode(nodeWrapper.document, 0);

    await writeFileContentToDisk({ filePath, code: summary });
    await saveComponent(singularName, summary); // Update Brain (single entry)

    console.log(chalk.green(`Cached aggregated component "${singularName}" to ${filePath}`));
    return `Successfully cached aggregated component "${singularName}" to ${filePath}.`;
}