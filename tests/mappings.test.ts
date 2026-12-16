import { catalogIndex, kitsuIndex, downloadMappings, readOverrides } from "../src/mappings";
afterEach(() => { jest.restoreAllMocks(); });
const row = (id: number, kitsu?: unknown, imdb?: unknown, type = "TV") => ({ anilist_id: id, kitsu_id: kitsu, imdb_id: imdb, type });
it("rejects conflicting Kitsu rows, invalid IDs and ownership across types", () => {
    const index = kitsuIndex([row(1, 10), row(1, 11), row(2, [20, 21]), row(3, 30), row(4, 30, undefined, "MOVIE"), row(5, 50), row(5, 50), row(6, "60"), row(7, 0), row(8, Number.MAX_SAFE_INTEGER + 1)]);
    for (const key of ["series:1", "series:2", "series:3", "movie:4", "series:6", "series:7", "series:8"]) expect(index.get(key)).toBeFalsy();
    expect(index.get("series:5")).toBe("kitsu:50");
});

it("rejects an oversized streamed body without relying on Content-Length", async () => {
    const network = jest.spyOn(global, "fetch").mockResolvedValue(new Response(new Uint8Array(16 * 1024 * 1024 + 1)));
    await expect(downloadMappings()).rejects.toThrow("16 MiB");
    expect(network).toHaveBeenCalledTimes(1);
});

it("rejects unusable Fribb data", () => {
    for (const rows of [[], {}, [row(99, undefined, "tt1234567")]]) expect(() => kitsuIndex(rows)).toThrow();
});

it.each(["network", "429", "503"])("retries a transient %s failure only once", async failure => {
    const network = jest.spyOn(global, "fetch");
    if (failure === "network") network.mockRejectedValueOnce(new Error("network"));
    else network.mockResolvedValueOnce(new Response("unavailable", { status: Number(failure), headers: { "Retry-After": "3" } }));
    network.mockResolvedValueOnce(new Response(JSON.stringify([row(1, 1)])));
    const timer = jest.spyOn(global, "setTimeout").mockImplementation(((callback: () => void) => { callback(); return 0; }) as any);
    expect(await downloadMappings()).toEqual([row(1, 1)]);
    expect(network).toHaveBeenCalledTimes(2);
    expect(timer).toHaveBeenCalledWith(expect.any(Function), failure === "network" ? 2000 : 3000);
});

it("does not retry malformed, forbidden, oversized or excessively delayed responses", async () => {
    const network = jest.spyOn(global, "fetch");
    for (const response of [new Response("invalid"), new Response("forbidden", { status: 403 }), new Response("", { headers: { "content-length": String(17 * 1024 * 1024) } }), new Response("retry", { status: 429, headers: { "Retry-After": "120" } })]) {
        network.mockResolvedValueOnce(response);
        await expect(downloadMappings()).rejects.toThrow();
    }
    expect(network).toHaveBeenCalledTimes(4);
});

it("stops after the second transient failure", async () => {
    const network = jest.spyOn(global, "fetch").mockResolvedValue(new Response("unavailable", { status: 503 }));
    jest.spyOn(global, "setTimeout").mockImplementation(((callback: () => void) => { callback(); return 0; }) as any);
    await expect(downloadMappings()).rejects.toThrow("503");
    expect(network).toHaveBeenCalledTimes(2);
});

const parent = (kitsu_id: number, imdb_id = "tt43685621", fromSeason = 1) => ({ kitsu_id, imdb_id, fromSeason });

describe("manual series overrides", () => {
    const rows = [row(199068, 51007, ["tt15660128"]), row(140187, 45312, ["tt2172653"])];
    const parents = [parent(51007, "tt15660128")];
    const correction = { id: "tt2172653", reason: "Use the series parent" };

    it("uses the configured Prince of Tennis II correction without changing earlier seasons", async () => {
        const links = catalogIndex(rows, parents, await readOverrides(process.cwd()));
        expect(links.get("series:199068")).toBe("tt2172653");
        expect(links.get("series:140187")).toBe("kitsu:45312");
        expect(catalogIndex(rows, parents, {}).get("series:199068")).toBe("kitsu:51007");
    });

    it("supports Kitsu and fills missing links before catalog deduplication", () => {
        const links = catalogIndex(rows, parents, {
            "199068": { id: "kitsu:6501", reason: "Use first season" },
            "99": correction,
        });
        expect(links.get("series:199068")).toBe("kitsu:6501");
        expect(links.get("series:99")).toBe("tt2172653");
        expect(links.has("movie:99")).toBe(false);
    });

    it("warns when Fribb already has the requested series parent", () => {
        const warning = jest.spyOn(console, "warn").mockImplementation(() => undefined);
        const links = catalogIndex(rows, parents, { "140187": correction });
        expect(warning).toHaveBeenCalledWith(expect.stringContaining("140187"));
        expect(links.get("series:140187")).toBe(correction.id);
    });

    it.each(["tvdb:254899", "tt15660128svg", "tt123", "tt0000000", "kitsu:0", "kitsu:12:3", "anilist:1", 42])(
        "rejects unsupported or malformed target %j", id => {
            expect(() => catalogIndex(rows, parents, { "199068": { ...correction, id } })).toThrow("overrides.json");
        });

    it.each([null, [], { "01": correction }, { "0": correction }, { "199068": null },
        { "199068": { ...correction, reason: " " } }, { "199068": { ...correction, extra: 1 } }])(
        "rejects invalid override configuration %j", input => {
            expect(() => catalogIndex(rows, parents, input)).toThrow("overrides.json");
        });
});

it("uses IMDb for both ONA parts while retaining existing Fribb parents as Kitsu", () => {
    const links = catalogIndex([
        row(205905, 50462, undefined, "ONA"), row(213356, 50835, [], "ONA"),
        row(3, 47083, ["tt26743760"]), row(4, 51007, "tt15660128"),
        row(5, 5, undefined, "MOVIE"), row(6, undefined, ["tt12057106"]), row(7, 7),
    ], [parent(50462), { ...parent(50835), fromEpisode: 27 }, parent(47083, "tt26743760"), parent(51007), parent(5)]);
    expect(links.get("series:205905")).toBe("tt43685621");
    expect(links.get("series:213356")).toBe("tt43685621");
    expect(links.get("series:3")).toBe("kitsu:47083");
    expect(links.get("series:4")).toBe("kitsu:51007");
    expect(links.get("movie:5")).toBe("kitsu:5");
    expect(links.get("series:6")).toBe("tt12057106");
    expect(links.get("series:7")).toBe("kitsu:7");
});

it("rejects ambiguous, malformed, unseasoned and movie parent associations", () => {
    const rows = [
        ...[1,2,3,4,5,6].map(id => row(id, id)),
        row(7, 7, "tt1234567", "MOVIE"),
        row(8, undefined, ["tt1234568", "tt1234569"]),
        row(9, undefined, "tt1234567"),
        row(10, undefined, "tt1234568", "MOVIE"),
        { ...row(11, 11), themoviedb_id: { movie: [42] } },
        row(12, 12, "tt1234568"), row(12, 13, "tt1234568"),
    ];
    const parents = [parent(1), parent(1, "tt1234568"), parent(2, "tt1234567svg"), parent(3, "tt1234568", 0),
        { kitsu_id: 4, imdb_id: "tt1234568" }, parent(5, "tt1234567"), parent(6, "tt1234568", -1), parent(11)];
    const links = catalogIndex(rows, parents);
    expect(catalogIndex(rows.reverse(), parents.reverse())).toEqual(links);
    for (const id of [1,2,3,4,5,6,11]) expect(links.get("series:" + id)).toBe("kitsu:" + id);
    for (const id of [7,8,9,10,12]) expect(links.get("series:" + id)).toBeFalsy();
    expect(links.get("movie:10")).toBeFalsy();
});

it.each([null, {}, [], [parent(1, "bad")]])("fails the build for unusable parent data %j", parents => {
    expect(() => catalogIndex([row(1, 1)], parents)).toThrow();
});
