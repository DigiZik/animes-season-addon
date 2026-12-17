import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { refreshCatalogs } from "../src/index";
import { Season } from "../src/query";
import { prepareCurrentYear } from "../src/current-year";
import { YearCatalogs } from "../src/stremio";

let root: string;
const today = new Date("2026-11-24T12:30:00Z");
const read = async (file: string) => JSON.parse(await fs.readFile(path.join(root, file), "utf8"));
beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "refresh-simple-"));
    const manifest = JSON.parse(await fs.readFile(path.resolve(__dirname, "../../manifest.json"), "utf8"));
    manifest.lastUpdatedAt = today.toISOString();
    await fs.writeFile(path.join(root, "manifest.json"), JSON.stringify(manifest));
    jest.spyOn(console, "log").mockImplementation(() => undefined);
});
afterEach(async () => {
    jest.restoreAllMocks();
    if (path.dirname(root) !== path.resolve(os.tmpdir())) throw Error("Unsafe cleanup");
    await fs.rm(root, { recursive: true, force: true });
});
const fakeYearFetch = () => jest.fn(async (year: number): Promise<YearCatalogs> => {
    const annual = { movie: [{ id: `anilist:${year}`, type: "movie" as const, name: `First ${year}` },
        { id: `anilist:${year + 10000}`, type: "movie" as const, name: "Second" }],
        series: [{ id: `anilist:${year}`, type: "series" as const, name: `First ${year}` },
        { id: `anilist:${year + 10000}`, type: "series" as const, name: "Second" }] };
    return { annual, seasons: Object.values(Season).map(() => annual) };
});

it("fetches one combined year, preserves history, and deduplicates annual lists", async () => {
    const dir = path.join(root, "catalog/series/anime_years_series");
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, "genre=2025.json"), "historical bytes");
    const fetch = fakeYearFetch();
    expect(await refreshCatalogs(root, today, false, fetch)).toEqual({ fetched: 1, firstYear: 2026, yearNow: 2026 });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls.every(([year]) => year === 2026)).toBe(true);
    expect(await fs.readFile(path.join(dir, "genre=2025.json"), "utf8")).toBe("historical bytes");
    for (const type of ["series", "movie"]) {
        const file = `catalog/${type}/anime_years_${type}.json`;
        expect((await read(file)).metas).toHaveLength(2);
        expect(await fs.readFile(path.join(root, file), "utf8")).toBe(JSON.stringify(await read(file), null, 2) + "\n");
        expect(await read(`catalog/${type}/anime_seasons_${type}.json`)).toEqual(await read(`catalog/${type}/anime_seasons_${type}/genre=FALL (Oct - Dec).json`));
    }
    await expect(fs.stat(path.join(root, ".season-data"))).rejects.toMatchObject({ code: "ENOENT" });
});

it("explicit history refresh rebuilds all years", async () => {
    const fetch = fakeYearFetch();
    expect((await refreshCatalogs(root, today, true, fetch)).fetched).toBe(26);
    expect((await read("catalog/movie/anime_years_movie/genre=2001.json")).metas[0].id).toBe("anilist:2001");
});

it("a late fetch failure leaves catalog sources and manifest unchanged", async () => {
    const dir = path.join(root, "catalog/series");
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, "anime_seasons_series.json");
    await fs.writeFile(file, "previous data");
    const before = await fs.readFile(path.join(root, "manifest.json"), "utf8");
    const fetch = fakeYearFetch();
    const good = await fetch(2026);
    fetch.mockResolvedValueOnce(good).mockRejectedValueOnce(new Error("later failure"));
    await expect(refreshCatalogs(root, today, true, fetch)).rejects.toThrow("later failure");
    expect(await fs.readFile(file, "utf8")).toBe("previous data");
    expect(await fs.readFile(path.join(root, "manifest.json"), "utf8")).toBe(before);
});

it("finalizes last year at rollover once, then returns to one current-year query", async () => {
    const fetch = fakeYearFetch(), now = new Date("2027-01-01T00:30:00Z");
    expect((await refreshCatalogs(root, now, false, fetch)).fetched).toBe(2);
    expect((await read("manifest.json")).catalogs.find((c: any) => c.id === "anime_years_series").extra[0].options[0]).toBe("2027");
    expect((await read("catalog/series/anime_years_series/genre=2026.json")).metas[0].id).toBe("anilist:2026");
    fetch.mockClear();
    expect((await refreshCatalogs(root, now, false, fetch)).fetched).toBe(1);
    expect(fetch.mock.calls.every(([year]) => year === 2027)).toBe(true);
});

it("blocks an unexpectedly empty existing year before any file is changed", async () => {
    const fetch = fakeYearFetch();
    await refreshCatalogs(root, today, false, fetch);
    const data = await fetch(2026);
    data.annual.series = [];
    const writes = jest.spyOn(fs, "writeFile");
    await expect(refreshCatalogs(root, today, false, async () => data)).rejects.toThrow("Refusing to empty");
    expect(writes).not.toHaveBeenCalled();
});

it("dates changed data accurately but does not rewrite identical refreshes", async () => {
    const fetch = fakeYearFetch();
    await refreshCatalogs(root, today, false, fetch);
    const before = await read("manifest.json");
    const write = jest.spyOn(fs, "writeFile");
    const tomorrow = new Date("2026-11-25T12:30:00Z");
    await refreshCatalogs(root, tomorrow, false, fetch);
    expect(write).not.toHaveBeenCalled();
    expect(await read("manifest.json")).toEqual(before);
    const changed = await fetch(2026); changed.annual = { movie: [{ id: "anilist:99", type: "movie", name: "New movie" }], series: changed.annual.series }; fetch.mockResolvedValueOnce(changed);
    await refreshCatalogs(root, tomorrow, false, fetch);
    expect((await read("manifest.json")).lastUpdatedAt).toBe(tomorrow.toISOString());
    expect((await read("manifest.json")).version).not.toBe(before.version);
});

it.each([
    ["2026-03-31T23:59:59Z", "WINTER (Jan - Mar)", 0],
    ["2026-04-01T00:00:00Z", "SPRING (Apr - Jun)", 1],
    ["2026-06-30T23:59:59Z", "SPRING (Apr - Jun)", 1],
    ["2026-07-01T00:00:00Z", "SUMMER (Jul - Sep)", 2],
    ["2026-09-30T23:59:59Z", "SUMMER (Jul - Sep)", 2],
    ["2026-10-01T00:00:00Z", "FALL (Oct - Dec)", 3],
    ["2026-12-31T23:59:59Z", "FALL (Oct - Dec)", 3],
    ["2027-01-01T00:00:00Z", "WINTER (Jan - Mar)", 0],
])("selects the correct default at %s", async (date, label, index) => {
    const fetch = jest.fn(async (year: number): Promise<YearCatalogs> => {
        const seasons = Object.values(Season).map((season, i) => ({
            movie: [{ id: `anilist:${year * 10 + i}`, type: "movie" as const, name: season }],
            series: [{ id: `anilist:${year * 10 + i}`, type: "series" as const, name: season }],
        }));
        return { seasons, annual: {
            movie: seasons.flatMap(s => s.movie), series: seasons.flatMap(s => s.series),
        } };
    });
    const now = new Date(date);
    await refreshCatalogs(root, now, false, fetch);
    await expect(prepareCurrentYear(root, now)).resolves.toMatchObject({ year: now.getUTCFullYear() });
    const manifest = await read("manifest.json");
    for (const type of ["movie", "series"]) {
        const catalog = manifest.catalogs.find((c: any) => c.type === type && c.id === `anime_seasons_${type}`);
        expect(catalog.extra[0].options).toEqual(["WINTER (Jan - Mar)", "SPRING (Apr - Jun)", "SUMMER (Jul - Sep)", "FALL (Oct - Dec)"]);
        const defaults = await read(`catalog/${type}/anime_seasons_${type}.json`);
        expect(defaults).toEqual(await read(`catalog/${type}/anime_seasons_${type}/genre=${label}.json`));
        expect(defaults.metas[0].id).toBe(`anilist:${now.getUTCFullYear() * 10 + index}`);
    }
});

it("updates the refresh date at a season boundary even when every season has identical cards", async () => {
    const fetch = fakeYearFetch();
    await refreshCatalogs(root, new Date("2026-03-31T12:30:00Z"), false, fetch);
    const before = await read("manifest.json");
    const now = new Date("2026-04-01T12:30:00Z");
    await refreshCatalogs(root, now, false, fetch);
    const after = await read("manifest.json");
    expect(after.lastUpdatedAt).toBe(now.toISOString());
    expect(after.version).not.toBe(before.version);
    expect(after.catalogs.map((c: any) => c.extra[0].options)).toEqual(before.catalogs.map((c: any) => c.extra[0].options));
    const writes = jest.spyOn(fs, "writeFile");
    await refreshCatalogs(root, new Date("2026-04-02T12:30:00Z"), false, fetch);
    expect(writes).not.toHaveBeenCalled();
});
