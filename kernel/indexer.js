import { pipeline } from '@xenova/transformers';
import fs from 'fs/promises';
import path from 'path';

// Use a small, fast, multi-lingual model suitable for local embedding
const EMBEDDING_MODEL = 'Xenova/all-MiniLM-L6-v2';

let embedder = null;

async function getEmbedder() {
    if (!embedder) {
        embedder = await pipeline('feature-extraction', EMBEDDING_MODEL);
    }
    return embedder;
}

// Simple text chunking
function chunkText(text, chunkSize = 500) {
    const words = text.split(/\s+/);
    const chunks = [];
    for (let i = 0; i < words.length; i += chunkSize) {
        chunks.push(words.slice(i, i + chunkSize).join(' '));
    }
    return chunks;
}

export async function indexFile(filePath) {
    const embedder = await getEmbedder();
    const content = await fs.readFile(filePath, 'utf-8');
    const chunks = chunkText(content);
    
    const indexedData = [];
    for (const chunk of chunks) {
        const output = await embedder(chunk, { pooling: 'mean', normalize: true });
        indexedData.push({
            chunk,
            embedding: Array.from(output.data)
        });
    }
    return indexedData;
}
