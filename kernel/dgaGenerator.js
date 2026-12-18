import { readFile } from '../services/file-executer.js';
import { createChatCompletionWithFallback } from '../services/aiClient.js';
import { DgaEngine } from '../services/dga-engine.js';
import chalk from 'chalk';

const dgaEngine = new DgaEngine();

export async function generateDgaComponent({ componentName, props = {} }) {
    // 1. Component Mapping (Generic to DGA)
    const componentMap = {
        'button': 'DgaButton',
        'input': 'DgaInputText',
        'label': 'DgaLabel'
    };

    const mappedName = componentMap[componentName.toLowerCase()] || componentName;

    // 2. Verify library is present
    const verified = await dgaEngine.verifyLibraryInstallation();
    if (!verified) {
        return "Error: DGA library not found. Please install the library first.";
    }

    // 3. Retrieve spec via DgaEngine using mapped name
    const componentSpec = await dgaEngine.getComponentSpec(mappedName);
    
    // 4. Generate Angular code
    // If not found, instruct to compose from known components instead of hallucinating.
    const prompt = `Generate a DGA-compliant Angular component for "${mappedName}" based on the Figma analysis.

    ${componentSpec && componentSpec.status !== 'Error' ? `Specification found: ${JSON.stringify(componentSpec, null, 2)}` : 'Component specification not found in library.'}

    Requested Props/Context: ${JSON.stringify(props)}

    MANDATORY RULES:
    1. VISUAL ASSET ENFORCEMENT: If the Figma analysis mentions images, logos, or visual placeholders, you MUST include them in the template using <img> tags or container divs with background images, positioned according to the analysis.
    2. DGA COMPLIANCE: If the component '${mappedName}' is not in the library, DO NOT hallucinate. Instead, compose the requested UI using existing library components (e.g., DgaInputText, DgaButton, DgaLabel) from '@dga/angular'.
    3. Use official @dga/angular component selectors for all interactive parts.
    4. Import all used components from '@dga/angular'.
    5. DO NOT generate custom CSS for interactive DGA components, but DO apply necessary layout CSS to match the Figma design (e.g., flexbox/grid for images/containers).
    6. Provide the complete Angular component code (TypeScript + Template).`;

    const response = await createChatCompletionWithFallback({
        messages: [{ role: 'user', content: prompt }],
        tools: [],
    });

    return response.choices[0].message.content;
}