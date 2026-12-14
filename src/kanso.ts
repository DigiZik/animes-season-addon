import { promises as fs } from "fs";
import path from "path";

const url = "https://github.com/Kanso-Project/database.anime.kanso/releases/latest/download/anime_mappings.db";
export const databasePath = (root: string) => path.join(root, ".cache", "kanso.db");

export function readParents(file: string): Map<string, string> {
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(file, { readOnly: true });
    try {
        // A primary association wins. Only consult episode rules for missing parents.
        // Never infer episode order or choose arbitrarily between competing parents.
        const rows = db.prepare(`
            WITH links AS (
                SELECT a.anilist_id AS id,
                    CASE WHEN a.thetvdb_id > 0 THEN a.thetvdb_id END AS direct,
                    CASE WHEN r.tvdb_id > 0 THEN r.tvdb_id END AS via_rule
                FROM anime a LEFT JOIN tvdb_rules r ON r.mal_id = a.mal_id
                WHERE a.anilist_id > 0
            )
            SELECT id, COALESCE(MIN(direct), MIN(via_rule)) AS parent
            FROM links GROUP BY id
            HAVING COUNT(DISTINCT direct) = 1
                OR (COUNT(direct) = 0 AND COUNT(DISTINCT via_rule) = 1)
        `).all();
        const parents = new Map<string, string>();
        for (const { id, parent } of rows) {
            if (Number.isSafeInteger(id) && Number.isSafeInteger(parent))
                parents.set("anilist:" + id, "tvdb:" + parent);
        }
        if (!parents.size) throw new Error("Kanso has no usable TVDB parents");
        return parents;
    } finally { db.close(); }
}

export async function downloadParents(root: string) {
    const file = databasePath(root);
    await fs.mkdir(path.dirname(file), { recursive: true });
    const response = await fetch(url, { signal: AbortSignal.timeout(90000) });
    if (!response.ok || !response.body) throw new Error("Kanso download failed: " + response.status);
    const temp = file + "." + process.pid;
    try {
        await fs.writeFile(temp, response.body as unknown as AsyncIterable<Uint8Array>);
        const parents = readParents(temp);
        await fs.rename(temp, file);
        return parents;
    } finally { await fs.rm(temp, { force: true }); }
}
