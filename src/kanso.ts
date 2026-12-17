import { Decisions, isImdb } from "./identity";
import { createHash } from "crypto";
import { promises as fs } from "fs";
import path from "path";

export type Candidate = {
    anilist_id: number; mal_id: number; anidb_id: number | null; kitsu_id: number | null;
    mixed_movie?: number; anime_media_type: string; imdb_id: string; thetvdb_id: number; themoviedb_id: number;
};

// Without Kitsu, require an independently reviewed AniList/TVDB/IMDb triple.
// These are checks on Kanso rows, never a source of output IDs.
const reviewed = new Set([
    "210482/262954/tt2359704", "205290/452275/tt33132245", "199366/429213/tt26007176",
    "153473/457362/tt28618226", "199432/471165/tt33502246", "174706/445215/tt31591491",
    "141917/454921/tt31391630", "174718/445239/tt32740054", "166416/449329/tt33292201",
    "185794/455868/tt34334970",
]);

export function readCandidates(file: string): Candidate[] {
    // Node 24 built-in. The project's transitive Node 20 types predate SQLite.
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(file, { readOnly: true });
    try {
        db.exec("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON");
        if (db.prepare("PRAGMA quick_check").get()?.quick_check !== "ok") throw new Error("Invalid Kanso SQLite database");
        const rows: Candidate[] = db.prepare(`
            SELECT anilist_id, mal_id, anidb_id, kitsu_id, anime_media_type, imdb_id, thetvdb_id, themoviedb_id,
                   imdb_id IN (SELECT imdb_id FROM anime WHERE global_media_type = 'movie'
                               OR anime_media_type = 'MOVIE') AS mixed_movie
            FROM anime
            WHERE global_media_type = 'show' AND anime_media_type IN ('TV','ONA')
              AND anilist_id > 0 AND mal_id > 0 AND thetvdb_id > 0 AND themoviedb_id > 0
              AND imdb_id LIKE 'tt%' AND (thetvdb_season IS NULL OR thetvdb_season > 0)
              AND anilist_id IN (SELECT anilist_id FROM anime GROUP BY anilist_id HAVING COUNT(*) = 1)
              AND imdb_id IN (SELECT imdb_id FROM anime GROUP BY imdb_id HAVING COUNT(DISTINCT thetvdb_id) = 1)
              AND NOT EXISTS (SELECT 1 FROM tvdb_rules r WHERE r.mal_id = anime.mal_id
                              AND (r.season = 0 OR r.tvdb_id <> anime.thetvdb_id))
        `).all();
        if (!rows.length || !rows.some(row => !row.mixed_movie && isImdb(row.imdb_id))) throw new Error("No Kanso show candidates");
        return rows;
    } finally { db.close(); }
}

const repo = "Kanso-Project/database.anime.kanso";
const limit = 32 * 1024 * 1024;
const hash = (data: Buffer) => createHash("sha256").update(data).digest("hex");

async function latest() {
    const response = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
        signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error(`Kanso release lookup failed: HTTP ${response.status}`);
    const { tag_name: tag, assets } = await response.json();
    const asset = assets?.find((entry: { name: string }) => entry.name === "anime_mappings.db");
    if (typeof tag !== "string" || !/^v\d{4}\.\d{2}\.\d{2}$/.test(tag) ||
        !/^sha256:[a-f0-9]{64}$/.test(asset?.digest) || !Number.isSafeInteger(asset.size) ||
        asset.size < 1 || asset.size > limit) throw new Error("Invalid Kanso release metadata");
    return { tag, digest: asset.digest.slice(7) as string, size: asset.size as number };
}

async function download(tag: string, digest: string, size: number) {
    const url = `https://github.com/${repo}/releases/download/${tag}/anime_mappings.db`;
    const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
    if (!response.ok || !response.body) throw new Error(`Kanso download failed: HTTP ${response.status}`);
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    for await (const chunk of response.body as any) {
        bytes += chunk.length;
        if (bytes > size) throw new Error("Kanso download exceeds advertised size");
        chunks.push(chunk);
    }
    const data = Buffer.concat(chunks, bytes);
    if (bytes !== size || hash(data) !== digest) throw new Error("Kanso checksum mismatch");
    return data;
}

export async function loadKanso(root: string, minimum = 1, status?: (version: string, mode: string) => void): Promise<Candidate[]> {
    const dir = path.join(root, ".cache", "kanso");
    await fs.mkdir(dir, { recursive: true });
    const saved = (await fs.readdir(dir)).filter(name => /^v\d{4}\.\d{2}\.\d{2}-[a-f0-9]{64}\.db$/.test(name)).sort().reverse();
    // A release can be republished under the same tag with a different digest.
    const marker = path.join(dir, "last-verified");
    const last = await fs.readFile(marker, "utf8").catch(() => "");
    if (saved.includes(last)) saved.unshift(...saved.splice(saved.indexOf(last), 1));
    const checked = (file: string) => {
        const rows = readCandidates(file);
        if (rows.filter(row => !row.mixed_movie && isImdb(row.imdb_id)).length < minimum)
            throw new Error("Kanso candidate count below minimum " + minimum);
        return rows;
    };
    const cached = async (name: string) => {
        const file = path.join(dir, name);
        if ((await fs.stat(file)).size > limit || !name.endsWith("-" + hash(await fs.readFile(file)) + ".db")) {
            throw new Error("Kanso cache checksum mismatch");
        }
        return checked(file);
    };
    try {
        const { tag, digest, size } = await latest();
        const name = `${tag}-${digest}.db`;
        if (saved.includes(name)) {
            try {
                const rows = await cached(name);
                if (name !== last) await fs.writeFile(marker, name);
                status?.(tag, "cached");
                console.log(`Using verified Kanso cache ${tag}`);
                return rows;
            } catch (error) { console.warn("Refreshing invalid Kanso cache", error); }
        }
        const data = await download(tag, digest, size);
        const temp = path.join(dir, `${name}.${process.pid}.tmp`);
        try {
            await fs.writeFile(temp, data);
            const rows = checked(temp);
            await fs.rename(temp, path.join(dir, name));
            await fs.writeFile(marker, name);
            console.log(`Verified Kanso ${tag} (${rows.length} candidates)`);
            status?.(tag, "downloaded");
            let haveBackup = false;
            for (const old of saved.filter(n => n !== name)) {
                if (!haveBackup) {
                    try {
                        await cached(old);
                        haveBackup = true;
                        continue;
                    } catch (error) { console.warn("Discarding damaged backup", error); }
                }
                await fs.unlink(path.join(dir, old)).catch(error => console.warn("Kanso cache cleanup failed", error));
            }
            return rows;
        } finally { await fs.rm(temp, { force: true }); }
    } catch (error) {
        for (const name of saved) {
            try {
                const rows = await cached(name);
                status?.(name.split("-")[0], "fallback");
                console.warn(`Kanso update failed (${(error as Error).message}). Using verified fallback ${name}.`);
                return rows;
            } catch (invalid) { console.warn("Skipping invalid Kanso cache", invalid); }
        }
        throw error;
    }
}

export function applyKanso(links: Map<string, string | null>, rows: Candidate[], fribb: any[],
    parents: ReadonlyMap<string, string | null>, films: Set<string>, decisions?: Decisions) {
    const candidates = new Map(rows.map(row => [row.anilist_id, row]));
    const byImdb = new Map<string, Candidate[]>();
    const matched = new Set<number>();
    const blocked = new Set<number>();
    for (const row of rows) {
        const group = byImdb.get(row.imdb_id) ?? [];
        group.push(row);
        byImdb.set(row.imdb_id, group);
    }
    for (const row of fribb) {
        if (!row) continue;
        const ids = Array.isArray(row.imdb_id) ? row.imdb_id : row.imdb_id == null ? [] : [row.imdb_id];
        for (const id of ids) {
            for (const candidate of byImdb.get(id) ?? []) {
                if ((row.tvdb_id && row.tvdb_id !== candidate.thetvdb_id) ||
                    (row.themoviedb_id?.tv && row.themoviedb_id.tv !== candidate.themoviedb_id)) {
                    blocked.add(candidate.anilist_id);
                }
            }
        }
        const id = row.anilist_id, c = candidates.get(id);
        if (!c) continue;
        // Some releases fold Idol Land PriPara into PriPara, conflicting with
        // AIOMetadata's existing tt14187740 association. Leave Kitsu intact.
        if (id === 132679 && c.imdb_id === "tt3803820") continue;
        if (ids.length || row.type !== c.anime_media_type || row.mal_id !== c.mal_id ||
            (row.anidb_id && c.anidb_id && row.anidb_id !== c.anidb_id) ||
            (row.tvdb_id && row.tvdb_id !== c.thetvdb_id) ||
            (row.themoviedb_id?.tv && row.themoviedb_id.tv !== c.themoviedb_id) ||
            (row.themoviedb_id?.movie && !row.themoviedb_id.tv)) blocked.add(id);
        else matched.add(id);
    }
    for (const id of matched) {
        const c = candidates.get(id)!;
        const imdb = c.imdb_id;
        const key = "series:" + id, current = links.get(key);
        const missing = current === undefined && c.kitsu_id === null;
        if (!missing && (!current || current !== "kitsu:" + c.kitsu_id || parents.has(current))) continue;
        if (blocked.has(id) || films.has(imdb) || c.mixed_movie || !isImdb(imdb)) {
            decisions?.set(key, { source: current ? "Kitsu" : "Unmapped", rejected: imdb,
                reason: c.mixed_movie || films.has(imdb) ? "Movie association" : "Conflicting or invalid Kanso parent" });
            continue;
        }
        if (missing && !reviewed.has(`${id}/${c.thetvdb_id}/${imdb}`)) {
            decisions?.set(key, { source: "Unmapped", rejected: imdb, reason: "No reviewed Kitsu-less match" });
            continue;
        }
        links.set(key, imdb);
        decisions?.set(key, { source: "Kanso" });
    }
}
