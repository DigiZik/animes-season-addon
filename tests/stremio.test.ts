import { fetchYearCatalogs } from "../src/stremio";
import { refreshCatalogs } from "../src/index";
import { promises as fs } from "fs";
import path from "path";
import os from "os";
import { Anilist } from "../src/request";

afterEach(() => jest.restoreAllMocks());
const anime = { format: "TV", season: "FALL", trending: 1, popularity: 1, isAdult: false, id: 205289, title: { english: "Norman the Snowman" }, genres: ["Fantasy"], tags: [], description: "Synopsis", seasonYear: 2026, coverImage: { large: "https://example.com/poster.jpg" } };
it("uses only the AniList annual request to build native IDs and fallback metadata", async () => {
    const network = jest.spyOn(global, "fetch").mockResolvedValue(new Response(JSON.stringify({ data: { Page: { pageInfo: { hasNextPage: false }, media: [{ ...anime, format: "MOVIE" }] } } })));
    expect((await fetchYearCatalogs(2026)).annual.movie[0]).toMatchObject({ id: "anilist:205289", type: "movie", name: "Norman the Snowman", releaseInfo: "2026" });
    expect(network).toHaveBeenCalledTimes(1);
    expect(network.mock.calls[0][0]).toBe("https://graphql.anilist.co");
    expect(network.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
});
it("does not append a partial season when one source ID is invalid", async () => {
    jest.spyOn(Anilist.prototype, "fetch").mockResolvedValue({ data: { Page: { pageInfo: { hasNextPage: false }, media: [anime, { ...anime, id: "bad" }] } } });
    await expect(fetchYearCatalogs(2026)).rejects.toThrow("Invalid source");
});
it("rejects an unexpected AniList response", async () => {
    jest.spyOn(Anilist.prototype, "fetch").mockResolvedValue({ data: null });
    await expect(fetchYearCatalogs(2026)).rejects.toThrow("pagination");
});
it("validates catalog writes instead of silently dropping bad entries", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "native-catalog-"));
    await fs.mkdir(path.join(root, "catalog/movie"), { recursive: true });
    const file = path.join(root, "catalog/movie/anime_years_movie.json"); await fs.writeFile(file, "previous");
    try {
        await fs.copyFile("refresh-state.json", path.join(root, "refresh-state.json"));
        await fs.copyFile("manifest.json", path.join(root, "manifest.json"));
        const invalid = { movie: [{ id: "tt40145204", type: "movie" as const, name: "Wrong ID" }], series: [] };
        await expect(refreshCatalogs(root, new Date(), false, async () => ({
            annual: invalid, seasons: Array(4).fill(invalid),
        }))).rejects.toThrow("anilist identity");
        expect(await fs.readFile(file, "utf8")).toBe("previous");
    } finally { if(path.dirname(root)!==path.resolve(os.tmpdir()))throw Error("Unsafe cleanup"); await fs.rm(root, { recursive: true, force: true }); }
});
