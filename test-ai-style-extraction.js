
import fs from 'fs/promises';
import path from 'path';

async function testStyleExtraction() {
    const metadataPath = path.resolve('skills', 'dga-compliance', 'data', 'component-metadata.json');
    const metadata = JSON.parse(await fs.readFile(metadataPath, 'utf-8'));
    const buttonMeta = metadata['dga-button'];

    // Simulation of AI task: Given props, find classes
    const props = { size: 'large', variant: 'primary' };
    
    // Check for explicit mapping
    const selector = buttonMeta.propMapping?.size?.[props.size] || buttonMeta.propMapping?.variant?.[props.variant];

    console.log('AI Query: size=large, variant=primary');
    console.log('Found selector via mapping:', selector);
    
    if (selector) {
        console.log('Test Passed: AI can reliably map props to selectors.');
    } else {
        console.log('Test Failed: Could not map props to selectors.');
    }
}

testStyleExtraction().catch(console.error);
