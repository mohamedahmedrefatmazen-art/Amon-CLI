import fs from 'fs';
import path from 'path';

// Store in a persistent location in the project root.
const STATS_FILE = path.join(process.cwd(), '.usage-stats.json');

function ensureStatsFile() {
    if (!fs.existsSync(STATS_FILE)) {
        fs.writeFileSync(STATS_FILE, JSON.stringify([], null, 2));
    }
}

export function recordUsage(usageData) {
    ensureStatsFile();
    const stats = JSON.parse(fs.readFileSync(STATS_FILE, 'utf8'));
    stats.push({
        ...usageData,
        timestamp: new Date().toISOString()
    });
    fs.writeFileSync(STATS_FILE, JSON.stringify(stats, null, 2));
}

export function getStats() {
    ensureStatsFile();
    return JSON.parse(fs.readFileSync(STATS_FILE, 'utf8'));
}
