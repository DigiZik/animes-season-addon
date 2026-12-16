import { promises as fs } from "fs";
import path from "path";

export type KitsuLinks = ReadonlyMap<string, string | null>;
export const snapshot = (root: string) => path.join(root, ".cache", "fribb.json");
const SERIES_TYPES = new Set(["TV", "TV_SHORT", "OVA", "ONA", "SPECIAL"]);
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

export async function downloadMappings(): Promise<unknown> {
    let response!: Response;
    // One retry only for transient request failures; parsing and size errors stay fatal.
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            response = await fetch(URL, { signal: AbortSignal.timeout(30000), redirect: "error" });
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
