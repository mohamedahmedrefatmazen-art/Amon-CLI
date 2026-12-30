import fs from 'node:fs/promises';
import { readFile, resolveInsideProject, getCurrentProjectPath } from '../services/file-executer.js';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AMON_ROOT = path.resolve(__dirname, '..');

export class MemoryManager {
    constructor() {
        this.memoryDir = '.amon-memory';
        this.summaryFile = 'project-summary.json';
    }

    async getProjectSummary() {
        try {
            const content = await readFile({ 
                filePath: path.join(this.memoryDir, this.summaryFile) 
            });
            if (content.startsWith('Error:')) return null;
            return JSON.parse(content);
        } catch (e) {
            return null;
        }
    }

    async loadDgaKnowledge() {
        try {
            const dgaPath = path.join(AMON_ROOT, 'dga-standard/COMPONENT_MAPPING.json');
            
            // We use fs directly here since readFile tool uses currentProjectPath (project root)
            const fs = await import('fs/promises');
            const content = await fs.readFile(dgaPath, 'utf-8');
            
            return JSON.parse(content);
        } catch (e) {
            return null;
        }
    }

    async updateProjectSummary(newSummaryData) {
        const current = await this.getProjectSummary() || {};
        const updated = { ...current, ...newSummaryData, lastUpdated: Date.now() };
        
        try {
            const { resolved: filePath, error } = await resolveInsideProject(
                path.join(this.memoryDir, this.summaryFile), getCurrentProjectPath()
            );
            if (error) throw new Error(error);
            const content = JSON.stringify(updated, null, 2);
            const expected = Buffer.byteLength(content);
            await fs.mkdir(path.dirname(filePath), { recursive: true });
            await fs.writeFile(filePath, content);
            const { size } = await fs.stat(filePath);
            if (size !== expected) {
                throw new Error(`${filePath}: expected ${expected} bytes, found ${size}`);
            }
        } catch (e) {
            return `Error writing summary: ${e.message}`;
        }
    }

    async getContextPrompt() {
        const summary = await this.getProjectSummary();
        if (!summary) return "No project summary available.";
        
        return `Project Context Summary:
Last Updated: ${new Date(summary.lastUpdated).toLocaleString()}
Current Focus: ${summary.currentFocus || 'None'}
Key Architectural Decisions: ${summary.keyDecisions?.join(', ') || 'None'}
Recent Changes: ${summary.recentChanges?.join(', ') || 'None'}`;
    }
}
