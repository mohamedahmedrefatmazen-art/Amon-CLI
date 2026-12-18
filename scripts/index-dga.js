import { indexFile } from '../kernel/indexer.js';
import { saveChunks } from '../kernel/vectorStore.js';
import path from 'path';
import fs from 'fs/promises';

async function indexDgaData() {
    // Index both the mapping and the tokens
    const targetFiles = [
        path.join(process.cwd(), 'dga-standard', 'COMPONENT_MAPPING.json'),
        path.join(process.cwd(), 'dga-standard', 'dga-tokens.css')
    ];
    
    console.log(`--- Indexing DGA Knowledge ---`);
    
    for (const targetFile of targetFiles) {
        try {
            // Verify it exists first
            await fs.access(targetFile);
            
            console.log(`Indexing ${path.basename(targetFile)}...`);
            const indexedData = await indexFile(targetFile);
            await saveChunks(targetFile, indexedData);
            
        } catch (error) {
            console.error(`DGA Indexing Failed for ${path.basename(targetFile)}:`, error.message);
        }
    }
    console.log('--- DGA Indexing Complete ---');
}

indexDgaData();