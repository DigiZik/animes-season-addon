import { Season, query, SEASONS } from "./query";
import { Anilist } from "./request";
import { fallbackMeta, Meta, TitleType } from "./native-meta";
export type { Meta } from "./native-meta";

export type SeasonCatalogs = Record<TitleType, Meta[]>;
const SERIES_FORMATS = new Set(["TV", "ONA"]);

export type YearCatalogs = { annual: SeasonCatalogs; seasons: SeasonCatalogs[] };

// One paginated sequence supplies both types and all four seasons.
export async function fetchYearCatalogs(year: number): Promise<YearCatalogs> {
    const rows: { meta: Meta; season: Season; trending: number; popularity: number }[] = [];
    const seen = new Set<string>(), client = new Anilist();
    for (let page = 1; ; page++) {
        const response = await client.fetch(query(year, page));
        const media = response?.data?.Page?.media, more = response?.data?.Page?.pageInfo?.hasNextPage;
        if (!Array.isArray(media) || typeof more !== "boolean") throw new Error("Invalid AniList yearly pagination response.");
        let fresh = 0;
        for (const anime of media) {
            if (typeof anime?.isAdult !== "boolean") throw new Error("Missing AniList adult classification.");
            const type = anime.format === "MOVIE" ? "movie" : SERIES_FORMATS.has(anime.format) ? "series" : undefined;
            if (!type) throw new Error("Missing or unsupported AniList format.");
            const meta = fallbackMeta(anime, type, year);
            if (seen.has(meta.id)) continue;
            seen.add(meta.id); fresh++;
            if (anime.isAdult) continue;
            // Match the original seasonal catalogs: exclude unseasoned entries.
            if (anime.season === null) continue;
            if (!SEASONS.includes(anime.season)) throw new Error("Invalid AniList season.");
            for (const field of ["trending", "popularity"]) {
                if (anime[field] !== null && (!Number.isSafeInteger(anime[field]) || anime[field] < 0)) throw new Error("Invalid AniList ranking score.");
            }
            rows.push({ meta, season: anime.season, trending: anime.trending ?? 0, popularity: anime.popularity ?? 0 });
        }
        if (!more) break;
        if (!fresh || page >= 1000) throw new Error("AniList pagination did not advance.");
    }
    const split = (items: typeof rows): SeasonCatalogs => {
        const catalogs: SeasonCatalogs = { movie: [], series: [] };
        for (const row of items) catalogs[row.meta.type].push(row.meta);
        return catalogs;
    };
    // AniList already supplies overall popularity order; ties use descending ID.
    const annual = split(rows);
    const seasons = SEASONS.map(season => split(rows.filter(row => row.season === season).sort((a, b) =>
        b.trending - a.trending || b.popularity - a.popularity || Number(b.meta.id.slice(8)) - Number(a.meta.id.slice(8)))));
    return { annual, seasons };
}
