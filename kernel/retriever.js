import { pipeline } from '@xenova/transformers';
import { loadAllEmbeddings } from './vectorStore.js';

// Reuse the same model as the indexer for consistency
const EMBEDDING_MODEL = 'Xenova/all-MiniLM-L6-v2';
let embedder = null;

async function getEmbedder() {
    if (!embedder) {
        embedder = await pipeline('feature-extraction', EMBEDDING_MODEL);
    }
    return embedder;
}

// Calculate Cosine Similarity between two vectors
function cosineSimilarity(vecA, vecB) {
    let dotProduct = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < vecA.length; i++) {
        dotProduct += vecA[i] * vecB[i];
        normA += vecA[i] * vecA[i];
        normB += vecB[i] * vecB[i];
    }
    return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

function checkCancellation(signal) {
    if (signal?.aborted) throw new DOMException('Cancelled by user.', 'AbortError');
}

export async function retrieveContext(query, topK = 3, { signal } = {}) {
    checkCancellation(signal);
    const embedder = await getEmbedder();
    checkCancellation(signal);
    
    // 1. Embed the query
    const output = await embedder(query, { pooling: 'mean', normalize: true });
    checkCancellation(signal);
    const queryEmbedding = Array.from(output.data);
    
    // 2. Load all stored embeddings
    const allEmbeddings = await loadAllEmbeddings();
    checkCancellation(signal);
    
    // 3. Search for top K
    const similarities = allEmbeddings.map(item => ({
        ...item,
        score: cosineSimilarity(queryEmbedding, item.embedding)
    }));
    
    // Sort by score descending
    similarities.sort((a, b) => b.score - a.score);
    
    return similarities.slice(0, topK);
}
