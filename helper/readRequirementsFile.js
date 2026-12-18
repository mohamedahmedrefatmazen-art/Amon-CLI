import chalk from 'chalk';
import fs from 'node:fs/promises';
import path from 'node:path';
import { PDFParse } from 'pdf-parse';

export async function readRequirementsFile(filePath) {
    try {
        const fileExtension = path.extname(filePath).toLowerCase();
        if (fileExtension === '.pdf') {
            try {
                const buffer = await fs.readFile(filePath);
                const parser = new PDFParse({ data: buffer });
                const result = await parser.getText();
                return result.text;
            } catch (err) {
                console.warn(chalk.yellow(`PDF parsing failed for ${filePath}, attempting to read as text.`));
                // Fallback to text reading if PDF parsing fails
                return await fs.readFile(filePath, 'utf-8');
            }
        }
        return await fs.readFile(filePath, 'utf-8');
    } catch (err) {
        console.log(chalk.red(err.message));
        return null;
    }
}
