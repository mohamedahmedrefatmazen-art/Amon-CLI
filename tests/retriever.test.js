import { mock, test } from 'node:test';
import assert from 'node:assert/strict';

const embed = mock.fn(async () => ({ data: [1] }));
const pipeline = mock.fn(async () => embed);
const loadAllEmbeddings = mock.fn(async () => []);
mock.module('@xenova/transformers', { namedExports: { pipeline } });
mock.module('../kernel/vectorStore.js', { namedExports: { loadAllEmbeddings } });
const { retrieveContext } = await import('../kernel/retriever.js');

test('already cancelled retrieval skips model setup and search', async () => {
    const signal = AbortSignal.abort('stop');
    await assert.rejects(retrieveContext('query', 3, { signal }), { name: 'AbortError' });
    assert.equal(pipeline.mock.callCount(), 0);
    assert.equal(embed.mock.callCount(), 0);
    assert.equal(loadAllEmbeddings.mock.callCount(), 0);
});

test('cancellation during embedding skips vector store access', async () => {
    const controller = new AbortController();
    embed.mock.mockImplementationOnce(async () => {
        controller.abort();
        return { data: [1] };
    });
    await assert.rejects(retrieveContext('query', 3, { signal: controller.signal }), { name: 'AbortError' });
    assert.equal(embed.mock.callCount(), 1);
    assert.equal(loadAllEmbeddings.mock.callCount(), 0);
});
