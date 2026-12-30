const FIGMA_API_BASE = "https://api.figma.com/v1";

export function parseFigmaUrl(url) {
    const fileKeyMatch = url.match(/figma\.com\/(?:file|design)\/([a-zA-Z0-9]+)/);
    if (!fileKeyMatch) return null;
    const fileKey = fileKeyMatch[1];

    // Handle node-id as query param OR appended with dash
    const nodeIdMatch = url.match(/(?:\?|-)node-id=([0-9]+(?:-[0-9]+)?)/);
    const nodeId = nodeIdMatch ? nodeIdMatch[1].replace("-", ":") : null;

    return { fileKey, nodeId };
}

export async function figmaRequest(path, token, retries = 3, backoff = 1000, onWarning) {
    const res = await fetch(`${FIGMA_API_BASE}${path}`, {
        headers: { "X-Figma-Token": token },
    });

    if (res.status === 429 && retries > 0) {
        const warning = `Figma API rate limited. Retrying in ${backoff}ms...`;
        if (onWarning) onWarning(warning);
        else console.log(warning);
        await new Promise(resolve => setTimeout(resolve, backoff));
        return figmaRequest(path, token, retries - 1, backoff * 2, onWarning);
    }

    if (!res.ok) {
        const body = await res.text();
        throw new Error(`Figma API error ${res.status}: ${body}`);
    }
    return res.json();
}

function extractColor(fills) {
    if (!Array.isArray(fills) || fills.length === 0) return null;
    const solid = fills.find((f) => f.type === "SOLID" && f.visible !== false);
    if (!solid) return null;
    const { r, g, b } = solid.color;
    const toHex = (v) => Math.round(v * 255).toString(16).padStart(2, "0");
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function extractState(name) {
    const match = name.match(/State=([a-zA-Z]+)/);
    return match ? match[1] : null;
}

export function summarizeNode(node, depth = 0, maxDepth = 6) {
    if (!node || depth > maxDepth) return "";

    const indent = "  ".repeat(depth);
    const lines = [];

    let line = `${indent}- [${node.type}] "${node.name}"`;
    
    // Explicitly add state if found in name
    const state = extractState(node.name);
    if (state) line += ` (State:${state})`;
    else if (node.absoluteBoundingBox) {
        const { width, height } = node.absoluteBoundingBox;
        line += ` (${Math.round(width)}x${Math.round(height)})`;
    }
    
    // Extract component properties if present
    if (node.componentProperties) {
        const props = Object.entries(node.componentProperties)
            .map(([key, val]) => `${key}:${val.value}`)
            .join(', ');
        line += ` [Props: ${props}]`;
    }

    const color = extractColor(node.fills);
    if (color) line += ` fill:${color}`;
    if (node.layoutMode && node.layoutMode !== "NONE") {
        line += ` layout:${node.layoutMode.toLowerCase()}`;
        if (node.itemSpacing) line += ` gap:${node.itemSpacing}`;
    }
    if (node.type === "TEXT" && node.characters) {
        line += ` text:"${node.characters.slice(0, 80)}"`;
    }
    lines.push(line);

    if (Array.isArray(node.children)) {
        const childrenToShow = node.children.slice(0, 30); // cap width too
        for (const child of childrenToShow) {
            lines.push(summarizeNode(child, depth + 1, maxDepth));
        }
        if (node.children.length > 30) {
            lines.push(`${indent}  ... (${node.children.length - 30} more children omitted)`);
        }
    }

    return lines.join("\n");
}

export async function readFigmaDesign(figmaUrl, token, { onWarning } = {}) {
    const parsed = parseFigmaUrl(figmaUrl);
    if (!parsed) {
        return "Error: that doesn't look like a valid Figma file URL.";
    }
    if (!parsed.nodeId) {
        return "Error: the URL needs a specific node selected (right-click a frame in Figma -> Copy link to selection), not just the whole file.";
    }

    try {
        const data = await figmaRequest(
            `/files/${parsed.fileKey}/nodes?ids=${parsed.nodeId}`,
            token,
            3,
            1000,
            onWarning,
        );
        const nodeWrapper = data.nodes[parsed.nodeId];
        if (!nodeWrapper) {
            return `Error: node ${parsed.nodeId} not found in this file.`;
        }
        return summarizeNode(nodeWrapper.document);
    } catch (error) {
        const warning = `Figma API error: ${error.message}`;
        if (onWarning) onWarning(warning);
        else console.log(warning);
        return `Error reading Figma design: ${error.message}`;
    }
}
