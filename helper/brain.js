import { readFile, writeFileContentToDisk } from '../services/file-executer.js';
import path from 'path';

const BRAIN_FILE = path.join('dga-standard', 'COMPONENT_MAPPING.json');

async function loadBrain() {
    try {
        const content = await readFile({ filePath: BRAIN_FILE });
        return JSON.parse(content);
    } catch (e) {
        return {};
    }
}

async function saveBrain(brain) {
    await writeFileContentToDisk({ filePath: BRAIN_FILE, code: JSON.stringify(brain, null, 2) });
}

export async function saveComponent(name, spec) {
    const brain = await loadBrain();
    brain[name.toLowerCase()] = typeof spec === 'string' ? { rawMarkdown: spec } : spec;
    await saveBrain(brain);
}

export async function getComponent(name) {
    const brain = await loadBrain();
    return brain[name.toLowerCase()] || null;
}

export async function addComponentIfNotExists(name, spec) {
    const brain = await loadBrain();
    const lowerName = name.toLowerCase();
    if (!brain[lowerName]) {
        brain[lowerName] = typeof spec === 'string' ? { rawMarkdown: spec } : spec;
        await saveBrain(brain);
        return true;
    }
    return false;
}
