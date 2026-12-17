import { Decisions, isImdb } from "./identity";
import { applyKanso, Candidate } from "./kanso";
import { promises as fs } from "fs";
import path from "path";

export type CatalogLinks = ReadonlyMap<string, string | null>;
export const snapshot = (root: string) => path.join(root, ".cache", "catalog-mappings.json");
const SERIES_TYPES = new Set(["TV", "TV_SHORT", "OVA", "ONA", "SPECIAL"]);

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
    if (isImdb(value)) return true;
    if (typeof value !== "string") return false;
    return /^kitsu:[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value.slice(6)));
}

export function parentIndex(parents: unknown) {
    if (!Array.isArray(parents)) throw new Error("Invalid TheBeastLT data");
    const byKitsu = new Map<string, string | null>();
    for (const row of parents) {
        if (!Number.isSafeInteger(row?.kitsu_id) || row.kitsu_id <= 0) continue;
        const key = "kitsu:" + row.kitsu_id;
        const id = isImdb(row.imdb_id) && Number.isSafeInteger(row.fromSeason) && row.fromSeason > 0 ? row.imdb_id : null;
        const previous = byKitsu.get(key);
        byKitsu.set(key, previous === undefined || previous === id ? id : null);
    }
    if (![...byKitsu.values()].some(Boolean)) throw new Error("No usable TheBeastLT series mappings");

    return byKitsu;
}

// Keep Kitsu when AIOMetadata already has a parent. Only fill gaps in Fribb.
export function catalogIndex(fribb: unknown, parents: unknown, overrides: unknown = {}, kanso: Candidate[] = [], decisions?: Decisions): CatalogLinks {
    if (!Array.isArray(fribb)) throw new Error("Invalid Fribb data");
    const links = kitsuIndex(fribb);
    const byKitsu = parentIndex(parents);

    // Collect provider IDs for each source and each proposed parent, including
    // Fribb rows without an AniList match.
    const providers = new Map<number | string, { tvdb: Set<number>; tmdb: Set<number> }>();
    const films = new Set<string>();
    const blocked = new Set<number>();
    const series = new Map<number, Set<unknown>>();
    for (const row of fribb) {
        const format = String(row?.type || "").toUpperCase().replace(/[ -]/g, "_");
        const ids = Array.isArray(row?.imdb_id) ? row.imdb_id : row?.imdb_id == null ? [] : [row.imdb_id];
        const id = row?.anilist_id;
        for (const key of [id, ...ids.filter(isImdb)]) {
            if (!key) continue;
            const refs = providers.get(key) ?? { tvdb: new Set<number>(), tmdb: new Set<number>() };
            if (row.tvdb_id) refs.tvdb.add(row.tvdb_id);
            if (row.themoviedb_id?.tv) refs.tmdb.add(row.themoviedb_id.tv);
            providers.set(key, refs);
        }
        if (format === "MOVIE" || (row?.themoviedb_id?.movie && !row.themoviedb_id.tv)) {
            for (const imdb of ids) if (isImdb(imdb)) films.add(imdb);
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
        if (!isImdb(imdb)) {
            if (kitsu && byKitsu.has(kitsu)) decisions?.set(key, { source: "Kitsu", reason: "Invalid or ambiguous TheBeastLT mapping" });
            continue;
        }
        const source = providers.get(id), target = providers.get(imdb);
        const conflict = (["tvdb", "tmdb"] as const).some(provider =>
            new Set([...(source?.[provider] ?? []), ...(target?.[provider] ?? [])]).size > 1);
        if (films.has(imdb) || conflict) {
            decisions?.set(key, { source: kitsu ? "Kitsu" : "Unmapped", rejected: imdb,
                reason: films.has(imdb) ? "Movie association" : "Conflicting TVDB or TMDB parents" });
            continue;
        }
        links.set(key, imdb);
        decisions?.set(key, { source: kitsu ? "TheBeastLT" : "Fribb IMDb" });
    }
    if (kanso.length) applyKanso(links, kanso, fribb, byKitsu, films, decisions);
    // Apply series corrections last so they also cover absent or ambiguous mappings.
    if (!overrides || typeof overrides !== "object" || Array.isArray(overrides)) {
        throw new Error("Expected an object keyed by AniList series ID in overrides.json");
    }
    for (const [source, target] of Object.entries(overrides)) {
        if (!/^[1-9]\d*$/.test(source) || !Number.isSafeInteger(Number(source)) ||
            !validOverrideId(target)) {
            throw new Error(`Invalid overrides.json entry for ${source}. Expected a numeric AniList ID and an IMDb or Kitsu ID.`);
        }
        const key = "series:" + source;
        const upstream = series.get(Number(source));
        if (links.get(key) === target || (upstream?.size === 1 && upstream.has(target))) {
            console.warn(`Review override for AniList ${source}: upstream already maps to ${target}.`);
        }
        links.set(key, target);
        decisions?.set(key, { source: "Override" });
    }
    return links;
}
