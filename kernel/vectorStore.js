import fs from 'fs/promises';
import path from 'path';

const STORE_DIR = path.join(process.cwd(), '.amon-memory', 'vector-store');
const INDEX_FILE = path.join(STORE_DIR, 'index.json');
const CHUNKS_DIR = path.join(STORE_DIR, 'chunks');

async function ensureDirs() {
    await fs.mkdir(STORE_DIR, { recursive: true });
    await fs.mkdir(CHUNKS_DIR, { recursive: true });
}

export async function saveChunks(filePath, indexedData) {
    await ensureDirs();
    
    // Create a unique filename based on the filePath
    const fileName = path.basename(filePath) + '-' + Date.now() + '.json';
    const chunkFilePath = path.join(CHUNKS_DIR, fileName);
    
    // Save the data
    await fs.writeFile(chunkFilePath, JSON.stringify(indexedData));
    
    // Update index
    let index = {};
    try {
        const indexContent = await fs.readFile(INDEX_FILE, 'utf-8');
        index = JSON.parse(indexContent);
    } catch (e) {
        // Ignore if file doesn't exist
    }
    
    index[filePath] = fileName;
    await fs.writeFile(INDEX_FILE, JSON.stringify(index, null, 2));
    
    return fileName;
}

export async function loadAllEmbeddings() {
    try {
        const indexContent = await fs.readFile(INDEX_FILE, 'utf-8');
        const index = JSON.parse(indexContent);
        
        let allEmbeddings = [];
        for (const [originalFile, chunkFile] of Object.entries(index)) {
            const data = await fs.readFile(path.join(CHUNKS_DIR, chunkFile), 'utf-8');
            const chunks = JSON.parse(data);
            allEmbeddings.push(...chunks.map(c => ({ ...c, source: originalFile })));
        }
        return allEmbeddings;
    } catch (e) {
        console.error('Failed to load embeddings:', e);
        return [];
    }
}
