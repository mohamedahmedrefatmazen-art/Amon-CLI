import fs from 'node:fs/promises';
import path from 'node:path';
import chalk from 'chalk';
function getActiveMentionQuery(text) {
    const match = text.match(/@(\S*)$/);
    return match ? match[1] : null;
}

async function listMathcingEntries(partialPath, rootDir=PROJECT_ROOT){
    // get the absolute, relative then actual path
    const absouteRoot = path.resolve(rootDir)
    // const absolutePartialPath = path.resolve(absouteRoot, partialPath)
    // const partialPath = path.relative(absouteRoot, absolutePartialPath);
    // 1. Split partialPath into a "directory part" (everything before the last /)
    const lastSlashIndex = partialPath.lastIndexOf('/');
    const directoryPart = lastSlashIndex === -1 ? '' : partialPath.slice(0, lastSlashIndex);
    const searchTerm = lastSlashIndex === -1 ? partialPath : partialPath.slice(lastSlashIndex + 1);
    // 2. Read the directory part (relative to rootDir) using fs.readdir with
    const directoryPath = path.join(absouteRoot, directoryPart);
    try {
        const entries = await fs.readdir(directoryPath, {withFileTypes: true});
        const matchingEntries = entries
            .filter(entry => entry.name.toLowerCase().includes(searchTerm.toLowerCase()))
            .map(entry => {
                const fullPath = path.join(directoryPath, entry.name);
                const relativeResult = path.relative(absouteRoot, fullPath);
                const normalizedResult = relativeResult.split(path.sep).join('/');
                return entry.isDirectory() ? `${normalizedResult}/`: normalizedResult
            });
        return matchingEntries;
    } catch (error) {
        console.log(chalk.yellow(`Warning: could not read directory ${directoryPath}`));
        return [];
    }
    
}
export { getActiveMentionQuery, listMathcingEntries };
