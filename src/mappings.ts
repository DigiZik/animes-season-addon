import { promises as fs } from "fs";
import path from "path";

export type CatalogLinks = ReadonlyMap<string, string | null>;
export const snapshot = (root: string) => path.join(root, ".cache", "catalog-mappings.json");
const SERIES_TYPES = new Set(["TV", "TV_SHORT", "OVA", "ONA", "SPECIAL"]);
const PARENTS_URL = "https://raw.githubusercontent.com/TheBeastLT/stremio-kitsu-anime/master/static/data/imdb_mapping.json";
const URL = "https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-full.json";

export function kitsuIndex(rows: unknown): Map<string, string | null> {
    if (!Array.isArray(rows)) throw new Error("Invalid Fribb data");
    const links = new Map<string, string | null>();
    const owners = new Map<string, string | null>();
    for (const row of rows) {
        const format = String(row?.type || "").toUpperCase().replace(/[ -]/g, "_");
        const type = format === "MOVIE" ? "movie" : SERIES_TYPES.has(format) ? "series" : undefined;
        if (!type || !Number.isSafeInteger(row.anilist_id) || row.anilist_id <= 0) continue;
        if (row.kitsu_id === undefined || row.kitsu_id === null) continue;
        const values = Array.isArray(row.kitsu_id) ? row.kitsu_id : [row.kitsu_id];
        const ids = [...new Set(values.filter((id: unknown) => Number.isSafeInteger(id) && Number(id) > 0))];
        const key = `${type}:${row.anilist_id}`;
        const id = ids.length === 1 && values.length > 0 && values.every((value: unknown) => Number.isSafeInteger(value) && Number(value) > 0) ? `kitsu:${ids[0]}` : null;
        const previous = links.get(key);
        links.set(key, previous === undefined || previous === id ? id : null);
        for (const value of ids) {
            const target = `kitsu:${value}`, owner = owners.get(target);
            owners.set(target, owner === undefined || owner === key ? key : null);
        }
    }
    for (const [key, id] of links) if (id && owners.get(id) === null) links.set(key, null);
    if (![...links.values()].some(Boolean)) throw new Error("No usable Kitsu IDs");
    return links;
}

export async function readOverrides(root: string): Promise<unknown> {
    return JSON.parse(await fs.readFile(path.join(root, "overrides.json"), "utf8"));
}

function validOverrideId(value: unknown): value is string {
    if (typeof value !== "string") return false;
    if (/^tt\d{7,}$/.test(value)) return /[1-9]/.test(value);
    return /^kitsu:[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value.slice(6)));
}

// Keep Kitsu when AIOMetadata already has a parent. Only fill gaps in Fribb.
export function catalogIndex(fribb: unknown, parents: unknown, overrides: unknown = {}): CatalogLinks {
    const links = kitsuIndex(fribb);
    if (!Array.isArray(fribb) || !Array.isArray(parents)) throw new Error("Invalid mapping datasets");
    const byKitsu = new Map<string, string | null>();
    const valid = (id: unknown): id is string => typeof id === "string" && /^tt\d{7,}$/.test(id);
    for (const row of parents) {
        if (!Number.isSafeInteger(row?.kitsu_id) || row.kitsu_id <= 0) continue;
        const key = "kitsu:" + row.kitsu_id;
        const id = valid(row.imdb_id) && Number.isSafeInteger(row.fromSeason) && row.fromSeason > 0 ? row.imdb_id : null;
        const previous = byKitsu.get(key);
        byKitsu.set(key, previous === undefined || previous === id ? id : null);
    }
    if (![...byKitsu.values()].some(Boolean)) throw new Error("No usable TheBeastLT series mappings");

    const films = new Set<string>();
    const blocked = new Set<number>();
    const series = new Map<number, Set<unknown>>();
    for (const row of fribb) {
        const format = String(row?.type || "").toUpperCase().replace(/[ -]/g, "_");
        const ids = Array.isArray(row?.imdb_id) ? row.imdb_id : row?.imdb_id == null ? [] : [row.imdb_id];
        const id = row?.anilist_id;
        if (format === "MOVIE" || (row?.themoviedb_id?.movie && !row.themoviedb_id.tv)) {
            for (const imdb of ids) if (valid(imdb)) films.add(imdb);
            blocked.add(id);
        } else if (SERIES_TYPES.has(format) && Number.isSafeInteger(id) && id > 0) {
            const candidates = series.get(id) ?? new Set<unknown>();
            for (const imdb of ids) candidates.add(imdb);
            series.set(id, candidates);
        }
    }
    for (const [id, candidates] of series) {
        if (blocked.has(id)) continue;
        const key = "series:" + id;
        const kitsu = links.get(key);
        // A null link means conflicting or malformed Kitsu data, not an absent ID.
        if (kitsu === null || (kitsu && candidates.size)) continue;
        const imdb = kitsu ? byKitsu.get(kitsu) : candidates.size === 1 ? candidates.values().next().value : null;
        if (valid(imdb) && !films.has(imdb)) links.set(key, imdb);
    }
    // Apply series corrections last so they also cover absent or ambiguous mappings.
    if (!overrides || typeof overrides !== "object" || Array.isArray(overrides)) {
        throw new Error("Expected an object keyed by AniList series ID in overrides.json");
    }
    for (const [source, entry] of Object.entries(overrides)) {
        if (!/^[1-9]\d*$/.test(source) || !Number.isSafeInteger(Number(source)) ||
            !validOverrideId(entry?.id) || typeof entry.reason !== "string" || !entry.reason.trim() ||
            Object.keys(entry).some(field => field !== "id" && field !== "reason")) {
            throw new Error(`Invalid overrides.json entry for ${source}. Expected a numeric AniList ID, an IMDb or Kitsu id and a reason.`);
        }
        const key = "series:" + source;
        const upstream = series.get(Number(source));
        if (links.get(key) === entry.id || (upstream?.size === 1 && upstream.has(entry.id))) {
            console.warn(`Review override for AniList ${source}: upstream already maps to ${entry.id}.`);
        }
        links.set(key, entry.id);
    }
    return links;
}

export async function downloadDatasets() {
    const [fribb, parents] = await Promise.all([downloadMappings(), downloadMappings(PARENTS_URL)]);
    return { fribb, parents };
}

export async function downloadMappings(url = URL): Promise<unknown> {
    let response!: Response;
    // One retry only for transient request failures; parsing and size errors stay fatal.
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            response = await fetch(url, { signal: AbortSignal.timeout(30000), redirect: "error" });
        } catch {
            if (attempt) throw new Error("Anime cross-reference network request failed.");
            await new Promise(resolve => setTimeout(resolve, 2000));
            continue;
        }
        if (response.ok) break;
        await response.body?.cancel();
        const retry = response.headers.get("retry-after");
        const delay = retry ? (/^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now()) : 2000;
        const wait = Number.isFinite(delay) ? Math.max(2000, delay) : 2000;
        const retryable = response.status === 429 || response.status >= 500;
        if (attempt || !retryable || wait > 60000) {
            throw new Error(`Anime cross-reference download failed (HTTP ${response.status}).`);
        }
        await new Promise(resolve => setTimeout(resolve, wait));
    }
    const limit = 16 * 1024 * 1024;
    if (Number(response.headers.get("content-length")) > limit || !response.body) {
        await response.body?.cancel();
        throw new Error("Invalid or oversized Anime mapping dataset.");
    }
    let bytes = 0;
    const chunks: Uint8Array[] = [];
    for await (const chunk of response.body as any) {
        bytes += chunk.length;
        if (bytes > limit) throw new Error("Anime mapping dataset exceeds 16 MiB.");
        chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks, bytes).toString("utf8"));
}
