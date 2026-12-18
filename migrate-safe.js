import { readFolder, readFile, writeFileContentToDisk } from './services/file-executer.js';
import path from 'path';

async function migrateSafe() {
    console.log("Starting safe migration to structured brain...");
    const brainFile = path.join('dga-standard', 'COMPONENT_MAPPING.json');
    const folder = 'dga-standard';
    
    const files = await readFolder({ folderPath: folder });
    const newBrain = {};

    if (typeof files === 'string' && files.startsWith('Error')) {
        console.error("Could not read directory");
        return;
    }

    for (const file of files) {
        if (file.endsWith('.md') && file !== 'DGA-GUIDE.md') {
            const componentName = path.basename(file, '.md').toLowerCase();
            console.log(`Processing ${componentName}...`);
            try {
                const content = await readFile({ filePath: path.join(folder, file) });
                newBrain[componentName] = { rawMarkdown: content };
            } catch (e) {
                console.error(`Failed to process ${file}: ${e.message}`);
            }
        }
    }

    await writeFileContentToDisk({ filePath: brainFile, code: JSON.stringify(newBrain, null, 2) });
    console.log("Safe migration complete. Brain updated.");
}

migrateSafe().catch(console.error);
