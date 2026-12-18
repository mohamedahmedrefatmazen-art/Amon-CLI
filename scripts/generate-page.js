import { generateDgaComponent } from '../kernel/dgaGenerator.js';
import { readFigmaDesign } from '../services/figmaClient.js';
import { getConfig } from '../services/config-service.js';
import fs from 'fs/promises';

async function generatePage(pageName, figmaUrl) {
    console.log(`--- Generating ${pageName} (Real Figma Integration) ---`);
    
    // 1. Get Figma Token
    const config = getConfig();
    const figmaToken = config.figmaAccessToken || process.env.FIGMA_ACCESS_TOKEN;
    
    if (!figmaToken) {
        console.error("Error: FIGMA_ACCESS_TOKEN not configured. Please set it in config or .env.");
        return;
    }

    // 2. Fetch Real Figma Design
    console.log(`Analyzing Figma design at ${figmaUrl}...`);
    const figmaAnalysis = await readFigmaDesign(figmaUrl, figmaToken);
    
    if (figmaAnalysis.startsWith("Error")) {
        console.error(figmaAnalysis);
        return;
    }
    
    // 3. Generate Component with Real Analysis
    const prompt = `Create a DGA-compliant Angular standalone component named '${pageName}Component'. 
    Use the following real design analysis data to inform your component structure, layout, and visual assets:
    
    ${figmaAnalysis}
    
    MANDATORY RULES:
    1. VISUAL ASSET ENFORCEMENT: Map all images/logos/illustrations from the Figma analysis provided above to Angular <img> tags or container backgrounds. Extract properties (alt text, etc.).
    2. DGA COMPLIANCE: Strictly use Dga selectors (e.g., DgaInputText, DgaButton) from '@dga/angular'.
    3. NO CUSTOM CSS: Layout CSS only.
    4. Provide complete Angular component (TS + HTML template).`;
    
    try {
        const result = await generateDgaComponent({ 
            componentName: pageName, 
            props: { prompt: prompt, figmaUrl: figmaUrl } 
        });
        
        const fileName = `${pageName.toLowerCase()}.component.ts`;
        await fs.writeFile(fileName, result);
        console.log(`\nResult saved to ${fileName}`);
    } catch (error) {
        console.error("Generation failed:", error);
    }
}

// node scripts/generate-page.js "PageName" "FigmaURL"
const [,, pageName, figmaUrl] = process.argv;
if (!pageName || !figmaUrl) {
    console.error("Usage: node scripts/generate-page.js <PageName> <FigmaURL>");
} else {
    generatePage(pageName, figmaUrl);
}
