import * as kanso from "../src/kanso";
import { promises as fs } from "fs";
import path from "path";
import os from "os";
import { prepareCurrentYear } from "../src/current-year";
import { buildAllPages } from "../src/build-pages";
import { verifyPages } from "../src/verify-pages";

jest.setTimeout(30000);
let root: string;
const today = new Date("2026-11-20T00:00:00Z");
const seasons = ["WINTER (Jan - Mar)", "SPRING (Apr - Jun)", "SUMMER (Jul - Sep)", "FALL (Oct - Dec)"];
const meta = (type: string, index: number) => ({ id: `anilist:${1000000 + index}`, type, name: `Anime ${index}`, poster: "https://example.com/poster.jpg" });
async function write(relative: string, data: unknown) {
    const file = path.join(root, relative);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify(data, null, 2) + "\n");
}
async function read(relative: string) { return JSON.parse(await fs.readFile(path.join(root, relative), "utf8")); }
async function fixture() {
    const catalogs = [];
    for (const type of ["series", "movie"]) {
        catalogs.push({ type, id: `anime_seasons_${type}`, name: `Anime Seasons (${type === "movie" ? "Movie" : "Series"})`, extra: [{ name: "genre", options: seasons, isRequired: false }], extraSupported: ["genre"] });
        catalogs.push({ type, id: `anime_years_${type}`, name: `Anime Years (${type === "movie" ? "Movie" : "Series"})`, extra: [{ name: "genre", options: Array.from({ length: 26 }, (_, i) => String(2026 - i)), isRequired: false }], extraSupported: ["genre"] });
        const seasonal = seasons.map((season, index) => [meta(type, index), { ...meta(type, 99), name: `First occurrence in ${season}` }]);
        await write(`catalog/${type}/anime_seasons_${type}.json`, { metas: seasonal[3] });
        for (let index = 0; index < seasons.length; index++) {
            await write(`catalog/${type}/anime_seasons_${type}/genre=${seasons[index]}.json`, { metas: seasonal[index] });
        }
        const annual = [seasonal[0][0], seasonal[0][1], seasonal[1][0], seasonal[2][0], seasonal[3][0]];
        await write(`catalog/${type}/anime_years_${type}.json`, { metas: annual });
        await write(`catalog/${type}/anime_years_${type}/genre=2026.json`, { metas: annual });
        for (let year = 2001; year <= 2025; year++) await write(`catalog/${type}/anime_years_${type}/genre=${year}.json`, { metas: [meta(type, year)] });
    }
    await write("manifest.json", { id: "original", name: "Anime", version: "1.20.1", catalogs, types: ["series", "movie"], resources: ["catalog"], idPrefixes: ["anilist"], lastUpdatedAt: today.toISOString() });
}

beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), "anime-year-test-")); await fixture(); });
afterEach(async () => {
    jest.restoreAllMocks();
    if (path.dirname(root) !== path.resolve(os.tmpdir())) throw Error("Unsafe cleanup");
    await fs.rm(root, { recursive: true, force: true });
});

it("validates membership and defaults without network requests or source writes", async () => {
    const network = jest.spyOn(global, "fetch").mockRejectedValue(new Error("Network must not be used"));
    const writes = jest.spyOn(fs, "writeFile");
    const before = await fs.readFile(path.join(root, "manifest.json"), "utf8");
    expect(await prepareCurrentYear(root, today)).toEqual({ year: 2026, counts: { series: 5, movie: 5 } });
    expect(network).not.toHaveBeenCalled();
    expect(writes).not.toHaveBeenCalled();
    expect(await fs.readFile(path.join(root, "manifest.json"), "utf8")).toBe(before);
    const annual = (await read("catalog/series/anime_years_series.json")).metas;
    expect(annual.map((item: any) => item.id)).toEqual([1000000, 1000099, 1000001, 1000002, 1000003].map(id => `anilist:${id}`));
    expect(annual[1].name).toBe("First occurrence in WINTER (Jan - Mar)");
});

it("accepts independently ordered annual catalogs and rejects missing or duplicate entries", async () => {
    const file = "catalog/series/anime_years_series/genre=2026.json";
    const annual = (await read(file)).metas.reverse();
    await write(file, { metas: annual });
    await write("catalog/series/anime_years_series.json", { metas: annual });
    await expect(prepareCurrentYear(root, today)).resolves.toMatchObject({ counts: { series: 5, movie: 5 } });
    await write(file, { metas: annual.slice(1) });
    await expect(prepareCurrentYear(root, today)).rejects.toThrow("annual membership");
    await write(file, { metas: [...annual, annual[0]] });
    await expect(prepareCurrentYear(root, today)).rejects.toThrow("Duplicate catalog IDs");
});

it("requires annual cards to match a seasonal card", async () => {
    const file = "catalog/series/anime_years_series/genre=2026.json";
    const annual = (await read(file)).metas;
    annual[0] = { ...annual[0], name: "Inconsistent fallback" };
    await write(file, { metas: annual });
    await write("catalog/series/anime_years_series.json", { metas: annual });
    await expect(prepareCurrentYear(root, today)).rejects.toThrow("annual card");
    await fixture();
    const updated = (await read(file)).metas;
    updated[1] = { ...updated[1], name: "First occurrence in FALL (Oct - Dec)" };
    await write(file, { metas: updated });
    await write("catalog/series/anime_years_series.json", { metas: updated });
    await expect(prepareCurrentYear(root, today)).resolves.toMatchObject({ counts: { series: 5 } });
});

it("publishes equivalent default and explicit current-year pages at fixed size 100", async () => {
    await prepareCurrentYear(root, today);
    const network = jest.spyOn(global, "fetch").mockRejectedValue(new Error("Unexpected network request"));
    await write(".pages/tvdb/manifest.json", {});
    const rows = ["TV","MOVIE"].flatMap((type, n) => [0,1,2,3,99,...Array.from({ length: 25 }, (_, i) => i + 2001)].map(i =>
        ({ type, anilist_id: 1000000 + i, kitsu_id: 1 + i + 100 * n })));
    const parents = [{ kitsu_id: 1, imdb_id: "tt1234567", fromSeason: 1 }];
    const overrides = { "1000000": "tt2172653" };
    await write("overrides.json", overrides);
    // Exercise the real download and cold-start checks with additional non-catalog records.
    const filler = Array.from({ length: 37000 }, (_, i) => ({ type: "TV", anilist_id: i + 1, kitsu_id: i + 20000 }));
    network.mockImplementation(async url => String(url).includes("Fribb/")
        ? new Response(JSON.stringify([...rows, ...filler]))
        : new Response(JSON.stringify([...parents, ...filler.slice(0, 6200).map(({ kitsu_id }) => ({ ...parents[0], kitsu_id }))])));
    jest.spyOn(kanso, "loadKanso").mockResolvedValue([]);
    await buildAllPages(root, today);
    expect(network).toHaveBeenCalledTimes(2);
    const diagnostics = await read(".cache/report/mappings.json");
    expect(diagnostics.coverage).toBe(100);
    expect(diagnostics.entries).toContainEqual(expect.objectContaining({ key: "series:1000000", source: "Override", id: "tt2172653" }));
    expect((await read(".pages/paginated/manifest.json")).idPrefixes).toEqual(["kitsu", "tt"]);
    await expect(read(".pages/tvdb/manifest.json")).rejects.toMatchObject({ code: "ENOENT" });
    expect((await read(".pages/paginated/catalog/series/anime_years_series.json")).metas[0].id).toBe("tt2172653");
    expect((await read(".pages/paginated/catalog/movie/anime_years_movie.json")).metas[0].id).toBe("kitsu:101");
    await expect(read(".pages/paginated/overrides.json")).rejects.toMatchObject({ code: "ENOENT" });
    expect((await verifyPages(root, { links: (await import("../src/mappings")).catalogIndex(rows, parents, overrides) })).variants).toBe(64);
    for (const type of ["series", "movie"]) {
        const base = `.pages/paginated/catalog/${type}/anime_years_${type}`;
        const first = await read(base + ".json");
        expect(first.metas[0].genres).toHaveLength(26);
        delete first.metas[0].genres;
        expect(first).toEqual(await read(base + "/genre=2026.json"));
        expect(await read(base + "/skip=0.json")).toEqual(await read(base + ".json"));
        for (const skip of [1, 5, 20]) {
            expect(await read(`${base}/skip=${skip}.json`)).toEqual(await read(`${base}/skip=${skip}&genre=2026.json`));
        }
    }
});

it("rejects stale defaults without silently repairing them", async () => {
    await write("catalog/movie/anime_years_movie.json", { metas: [] });
    const writes = jest.spyOn(fs, "writeFile");
    await expect(prepareCurrentYear(root, today)).rejects.toThrow("Stale catalog");
    expect(writes).not.toHaveBeenCalled();
    expect((await read("catalog/movie/anime_years_movie.json")).metas).toEqual([]);
});

it("rejects missing or invalid seasonal sources and stale year-filter options", async () => {
    const file = "catalog/movie/anime_seasons_movie/genre=FALL (Oct - Dec).json";
    await fs.unlink(path.join(root, file));
    await expect(prepareCurrentYear(root, today)).rejects.toMatchObject({ code: "ENOENT" });
    await write(file, { metas: [{ id: "bad", type: "series", name: "Invalid" }] });
    await expect(prepareCurrentYear(root, today)).rejects.toThrow("Invalid metadata");
    await fixture();
    const manifest = await read("manifest.json");
    manifest.catalogs[1].extra[0].options = ["2025"];
    await write("manifest.json", manifest);
    await expect(prepareCurrentYear(root, today)).rejects.toThrow("Stale Anime Years options");
});

it("requires refreshed seasonal data at year rollover without changing existing files", async () => {
    const oldYear = await fs.readFile(path.join(root, "catalog/series/anime_years_series/genre=2026.json"));
    const writes = jest.spyOn(fs, "writeFile");
    await expect(prepareCurrentYear(root, new Date("2027-01-01T00:00:00Z"))).rejects.toThrow("Refresh AniList data");
    expect(writes).not.toHaveBeenCalled();
    expect(await fs.readFile(path.join(root, "catalog/series/anime_years_series/genre=2026.json"))).toEqual(oldYear);
});

it("accepts legitimate empty seasons and annual lists", async () => {
    for (const type of ["series", "movie"]) {
        for (const season of seasons) await write(`catalog/${type}/anime_seasons_${type}/genre=${season}.json`, { metas: [] });
        for (const file of [`anime_seasons_${type}.json`, `anime_years_${type}.json`, `anime_years_${type}/genre=2026.json`]) await write(`catalog/${type}/${file}`, { metas: [] });
    }
    expect((await prepareCurrentYear(root, today)).counts).toEqual({ series: 0, movie: 0 });
});

it("rejects rotated season options even when the saved default is valid", async () => {
    const manifest = await read("manifest.json");
    const seasonal = manifest.catalogs.find((c: any) => c.id === "anime_seasons_series");
    seasonal.extra[0].options = [seasons[3], ...seasons.slice(0, 3)];
    await write("manifest.json", manifest);
    await expect(prepareCurrentYear(root, today)).rejects.toThrow("Invalid season option order");
});
