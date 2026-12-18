
import fs from 'fs/promises';
import path from 'path';

async function testMetadata() {
    const metadataPath = path.resolve('skills', 'dga-compliance', 'data', 'component-metadata.json');
    const metadata = JSON.parse(await fs.readFile(metadataPath, 'utf-8'));

    // Test 1: dga-button exists
    if (!metadata['dga-button']) {
        throw new Error('dga-button missing');
    }

    // Test 2: Styles structure
    const styles = metadata['dga-button'].styles;
    if (!styles.base || !styles.variants) {
        throw new Error('dga-button styles structure incorrect');
    }

    // Test 3: Prop existence (check for 'size')
    const props = metadata['dga-button'].props;
    if (!props.find(p => p.name === 'size')) {
        throw new Error('dga-button props missing "size"');
    }

    console.log('Test Passed: dga-button metadata structure valid.', props);
}

testMetadata().catch(err => {
    console.error('Test Failed:', err);
    process.exit(1);
});
