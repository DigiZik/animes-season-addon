import { createHash } from "crypto";
import { promises as fs } from "fs";
import path from "path";
import { isImdb } from "./identity";

const urls = {
    fribb: "https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-full.json",
    parents: "https://raw.githubusercontent.com/TheBeastLT/stremio-kitsu-anime/master/static/data/imdb_mapping.json",
};
type Provider = keyof typeof urls;
type Copy = { rows: unknown[]; digest: string; etag?: string; downloaded: string };
const digest = (rows: unknown[]) => createHash("sha256").update(JSON.stringify(rows)).digest("hex");
const limit = 16 * 1024 * 1024;
class InvalidData extends Error {}

async function request(url: string, cached?: Copy): Promise<{ rows: unknown; etag?: string } | undefined> {
    for (let attempt = 0; ; attempt++) {
        let delay = 2000;
        try {
            const response = await fetch(url, {
                signal: AbortSignal.timeout(30000), redirect: "error",
                headers: cached?.etag ? { "If-None-Match": cached.etag } : {},
            });
            if (response.status === 304 && cached?.etag) return;
            if (!response.ok) {
                await response.body?.cancel();
                const retry = response.headers.get("retry-after");
                const ms = retry && (/^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now());
                if (ms && Number.isFinite(ms)) delay = Math.max(delay, ms);
                const message = "Mapping download failed (HTTP " + response.status + ")";
                if (delay > 60000 || (response.status !== 429 && response.status < 500)) throw new InvalidData(message);
                throw new Error(message);
            }
            if (Number(response.headers.get("content-length")) > limit || !response.body) {
                await response.body?.cancel();
                throw new InvalidData("Invalid or oversized mapping dataset");
            }
            const chunks: Uint8Array[] = [];
            let bytes = 0;
            for await (const chunk of response.body as any) {
                bytes += chunk.length;
                if (bytes > limit) throw new InvalidData("Mapping dataset exceeds 16 MiB");
                chunks.push(chunk);
            }
            return { rows: JSON.parse(Buffer.concat(chunks, bytes).toString("utf8")),
                etag: response.headers.get("etag") || undefined };
        } catch (error) {
            if (attempt || error instanceof InvalidData || error instanceof SyntaxError) throw error;
            await new Promise(resolve => setTimeout(resolve, delay));
        }
    }
}

export async function downloadMappings(url = urls.fribb) {
    return (await request(url))?.rows;
}

function usable(provider: Provider, rows: any[]) {
    return rows.filter(r => Number.isSafeInteger(r?.kitsu_id) && r.kitsu_id > 0 &&
        (provider === "fribb" ? Number.isSafeInteger(r.anilist_id) && r.anilist_id > 0 && typeof r.type === "string" :
            isImdb(r.imdb_id) && Number.isSafeInteger(r.fromSeason) && r.fromSeason > 0)).length;
}

// Floor counts cover cold builds. Compare both raw and usable rows on warm builds.
export function validateRows(provider: Provider, rows: unknown, previous?: unknown[]): asserts rows is unknown[] {
    const [total, valid] = provider === "fribb" ? [40072, 17735] : [6776, 3695];
    if (!Array.isArray(rows) || rows.length < 0.9 * Math.max(total, previous?.length ?? 0) ||
        usable(provider, rows) < 0.9 * Math.max(valid, previous ? usable(provider, previous) : 0))
        throw new InvalidData(provider + " row count or usable mappings dropped by more than 10%");
}

export async function dataset(root: string, provider: Provider) {
    const file = path.join(root, ".cache", "verified", provider + ".json");
    let cached: Copy | undefined;
    try {
        const copy: Copy = JSON.parse(await fs.readFile(file, "utf8"));
        validateRows(provider, copy.rows);
        if (digest(copy.rows) !== copy.digest || !Number.isFinite(Date.parse(copy.downloaded)))
            throw new InvalidData("Bad cache checksum or date");
        cached = copy;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.warn("Ignoring invalid " + provider + " cache", error);
    }
    try {
        const result = await request(urls[provider], cached);
        if (!result && cached) return { ...cached, mode: "unchanged" };
        const rows = result?.rows;
        validateRows(provider, rows, cached?.rows);
        const hash = digest(rows);
        return { rows, digest: hash, etag: result?.etag, mode: "downloaded",
            downloaded: cached?.digest === hash ? cached.downloaded : new Date().toISOString() };
    } catch (error) {
        if (!cached) throw error;
        console.warn(provider + " update failed, using verified copy from " + cached.downloaded, error);
        return { ...cached, mode: "fallback" };
    }
}

export async function saveVerified(root: string, name: Provider | "baseline", value: unknown) {
    const dir = path.join(root, ".cache", "verified");
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, name + ".json");
    const temp = file + "." + process.pid + ".tmp";
    await fs.writeFile(temp, JSON.stringify(value));
    await fs.rename(temp, file);
}
