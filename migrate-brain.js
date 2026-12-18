import { readFile, writeFileContentToDisk } from './services/file-executer.js';
import { saveComponent } from './helper/brain.js';
import path from 'path';

async function migrateBrain() {
    console.log("Migrating brain to structured format...");
    try {
        const brainFile = path.join('dga-standard', 'COMPONENT_MAPPING.json');
        const content = await readFile({ filePath: brainFile });
        const brain = JSON.parse(content);

        for (const [key, value] of Object.entries(brain)) {
            if (typeof value === 'string') {
                console.log(`Migrating ${key}...`);
                await saveComponent(key, value); // saveComponent now wraps string in { rawMarkdown: value }
            }
        }
        console.log("Migration complete.");
    } catch (e) {
        console.error("Migration failed:", e.message);
    }
}

migrateBrain().catch(console.error);
