import { downloadMappings, dataset, saveVerified } from "../src/datasets";
import { regressions } from "../src/report";
import { catalogIndex, kitsuIndex, readOverrides } from "../src/mappings";
afterEach(() => { jest.restoreAllMocks(); });
const row = (id: number, kitsu?: unknown, imdb?: unknown, type = "TV") => ({ anilist_id: id, kitsu_id: kitsu, imdb_id: imdb, type });
it("rejects conflicting Kitsu rows, invalid IDs and ownership across types", () => {
    const index = kitsuIndex([row(1, 10), row(1, 11), row(2, [20, 21]), row(3, 30), row(4, 30, undefined, "MOVIE"), row(5, 50), row(5, 50), row(6, "60"), row(7, 0), row(8, Number.MAX_SAFE_INTEGER + 1)]);
    for (const key of ["series:1", "series:2", "series:3", "movie:4", "series:6", "series:7", "series:8"]) expect(index.get(key)).toBeFalsy();
    expect(index.get("series:5")).toBe("kitsu:50");
});

it("accepts valid JSON above the former size cap and handles compressed wire lengths", async () => {
    const network = jest.spyOn(global, "fetch")
        .mockResolvedValueOnce(new Response(" ".repeat(16 * 1024 * 1024) + "[]"))
        .mockResolvedValueOnce(new Response("[]", { headers: { "content-encoding": "gzip", "content-length": "22" } }));
    await expect(downloadMappings()).resolves.toEqual([]);
    await expect(downloadMappings()).resolves.toEqual([]);
    expect(network).toHaveBeenCalledTimes(2);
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

it("does not retry malformed, forbidden, length-mismatched or excessively delayed responses", async () => {
    const network = jest.spyOn(global, "fetch");
    for (const response of [new Response("invalid"), new Response("forbidden", { status: 403 }), new Response("[]", { headers: { "content-length": "12" } }), new Response("retry", { status: 429, headers: { "Retry-After": "120" } })]) {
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

describe("Kanso IMDb fallback", () => {
    const candidate = {
        anilist_id: 206215, kitsu_id: 50979, mal_id: 62717, anidb_id: null,
        imdb_id: "tt11379008", thetvdb_id: 365782, themoviedb_id: 87007, anime_media_type: "ONA",
    };
    const source = { ...row(206215, 50979, undefined, "ONA"), mal_id: 62717 };
    const parents = [parent(1)];

    it("groups all seven Martial Universe installments without manual overrides", async () => {
        const overrides = {};
        const candidates = [[107744,42326,39024],[121177,43289,42266],[122670,45076,49570],
            [153495,48242,57183],[185748,49520,60541],[202660,50398,62249],[206215,50979,62717]]
            .map(([anilist_id, kitsu_id, mal_id]) => ({ ...candidate, anilist_id, kitsu_id, mal_id }));
        const rows = candidates.map(c => ({ ...row(c.anilist_id, c.kitsu_id, undefined, "ONA"), mal_id: c.mal_id }));
        const links = catalogIndex(rows, parents, overrides, candidates);
        for (const c of candidates) expect(links.get("series:" + c.anilist_id)).toBe("tt11379008");
    });

    it("respects Fribb, TheBeastLT, conflicting entries and manual overrides", () => {
        const key = "series:206215";
        const known = { ...source, imdb_id: "tt1234567" };
        expect(catalogIndex([known], parents, {}, [candidate]).get(key)).toBe("kitsu:50979");
        expect(catalogIndex([source], [parent(50979)], {}, [candidate]).get(key)).toBe("tt43685621");
        expect(catalogIndex([source], [...parents, parent(50979), parent(50979, "tt1234567")], {}, [candidate]).get(key)).toBe("kitsu:50979");
        expect(catalogIndex([source], parents, { "206215": "kitsu:10" }, [candidate]).get(key)).toBe("kitsu:10");
        const film = row(42, 52, [candidate.imdb_id], "MOVIE");
        const links = catalogIndex([source, film], parents, {}, [candidate]);
        expect(links.get(key)).toBe("kitsu:50979");
        expect(links.get("movie:42")).toBe("kitsu:52");
    });

    it.each([{ mal_id: 2 }, { kitsu_id: 99 }, { anime_media_type: "TV" },
        { imdb_id: "tvdb:365782" }, { imdb_id: "tt11379008svg" }])("ignores mismatches %j", change => {
        expect(catalogIndex([source], parents, {}, [{ ...candidate, ...change }]).get("series:206215")).toBe("kitsu:50979");
    });

    it("isolates a conflicting TMDB association from other seasons of the same parent", () => {
        const anchor = { ...row(1, 10, [candidate.imdb_id]), themoviedb_id: { tv: 87007 } };
        const other = { ...source, anilist_id: 2, kitsu_id: 20, mal_id: 22 };
        const conflicting = { ...candidate, ...other, imdb_id: candidate.imdb_id, themoviedb_id: 999 };
        const links = catalogIndex([source, anchor, other], parents, {}, [candidate, conflicting]);
        expect(links.get("series:2")).toBe("kitsu:20");
        expect(links.get("series:206215")).toBe("tt11379008");
    });

    it("requires a reviewed triple when Kitsu is absent", () => {
        const missing = { ...source, anilist_id: 205290, kitsu_id: undefined, mal_id: 62728 };
        const reviewed = { ...candidate, anilist_id: 205290, mal_id: 62728, kitsu_id: null, thetvdb_id: 452275, imdb_id: "tt33132245" };
        const input = [missing, row(42, 52)];
        expect(catalogIndex(input, parents, {}, [reviewed]).get("series:205290")).toBe("tt33132245");
        expect(catalogIndex(input, parents, {}, [{ ...reviewed, imdb_id: "tt1234567" }]).has("series:205290")).toBe(false);
    });
});

describe("Kanso release cache", () => {
    const { DatabaseSync } = require("node:sqlite");
    const { createHash } = require("crypto");
    const { loadKanso } = require("../src/kanso");
    const fs = require("fs").promises;
    const path = require("path");
    let root: string, dir: string, data: Buffer;
    let network: jest.SpyInstance;
    const json = (value: unknown) => new Response(JSON.stringify(value));
    const release = (version: string, bytes: Buffer = data) => json({
        tag_name: version, assets: [{ name: "anime_mappings.db", size: bytes.length,
            digest: "sha256:" + createHash("sha256").update(bytes).digest("hex") }]
    });
    const offer = (version: string, bytes = data) => network.mockResolvedValueOnce(release(version, bytes))
        .mockResolvedValueOnce(new Response(bytes));

    beforeEach(async () => {
        root = await fs.mkdtemp(path.join(require("os").tmpdir(), "kanso-test-"));
        dir = path.join(root, ".cache", "kanso");
        const file = path.join(root, "fixture.db");
        const db = new DatabaseSync(file);
        try {
            db.exec(`CREATE TABLE anime(anilist_id, mal_id, anidb_id, kitsu_id, anime_media_type,
                imdb_id, thetvdb_id, themoviedb_id, global_media_type, thetvdb_season);
                CREATE TABLE tvdb_rules(mal_id, tvdb_id, season);
                INSERT INTO anime VALUES (1,2,3,4,'ONA','tt1234567',5,6,'show',1);`);
        } finally { db.close(); }
        data = await fs.readFile(file);
        network = jest.spyOn(global, "fetch").mockRejectedValue(new Error("offline"));
        jest.spyOn(console, "warn").mockImplementation(() => {});
        jest.spyOn(console, "log").mockImplementation(() => {});
    });
    afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

    it("checks latest on every build, reuses verified bytes and repairs corrupt cache", async () => {
        offer("v2026.12.01");
        const result = await loadKanso(root);
        expect(result[0].imdb_id).toBe("tt1234567");
        expect(network.mock.calls[0][0]).toMatch(/releases\/latest$/);
        expect(network.mock.calls[1][0]).toMatch(/v2026.12.01\/anime_mappings.db$/);
        network.mockResolvedValueOnce(release("v2026.12.01"));
        expect(await loadKanso(root)).toEqual(result);
        expect(network).toHaveBeenCalledTimes(3);
        await fs.writeFile(path.join(dir, await fs.readFile(path.join(dir, "last-verified"), "utf8")), "broken");
        await expect(loadKanso(root)).rejects.toThrow("offline");
        offer("v2026.12.01");
        expect(await loadKanso(root)).toEqual(result);
        expect(network).toHaveBeenCalledTimes(6);
    });

    it("retains the last good database on missing metadata, HTTP failure, bad hashes or invalid SQLite", async () => {
        offer("v2026.12.01");
        const result = await loadKanso(root);
        const before = await fs.readdir(dir);
        network.mockResolvedValueOnce(json({ tag_name: "v2026.12.02", assets: [] }));
        expect(await loadKanso(root)).toEqual(result);
        network.mockResolvedValueOnce(release("v2026.12.02")).mockResolvedValueOnce(new Response("", { status: 503 }));
        expect(await loadKanso(root)).toEqual(result);
        network.mockResolvedValueOnce(release("v2026.12.02")).mockResolvedValueOnce(new Response(Buffer.alloc(data.length)));
        expect(await loadKanso(root)).toEqual(result);
        offer("v2026.12.02", Buffer.from("not SQLite"));
        expect(await loadKanso(root)).toEqual(result);
        expect(await fs.readdir(dir)).toEqual(before);
        expect(console.warn).toHaveBeenCalledTimes(4);
    });

    it("updates automatically, keeps two releases and skips damaged fallback files", async () => {
        for (const tag of ["v2026.12.01", "v2026.12.02", "v2026.12.03"]) {
            offer(tag);
            await loadKanso(root);
        }
        const files = (await fs.readdir(dir)).filter((name: string) => name.endsWith(".db")).sort();
        expect(files).toHaveLength(2);
        expect(files[0]).toMatch(/^v2026.12.02-/);
        await loadKanso(root);
        expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("fallback v2026.12.03"));
        await fs.writeFile(path.join(dir, files[1]), "damaged");
        await loadKanso(root);
        expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("fallback v2026.12.02"));
    });

    it("keeps the valid backup when rotating away from a corrupt current release", async () => {
        for (const tag of ["v2026.12.01", "v2026.12.02"]) {
            offer(tag);
            await loadKanso(root);
        }
        const damage = async () => fs.writeFile(path.join(dir, await fs.readFile(path.join(dir, "last-verified"), "utf8")), "bad");
        await damage();
        offer("v2026.12.03");
        await loadKanso(root);
        await damage();
        await loadKanso(root);
        expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("fallback v2026.12.01"));
    });

    it("detects a movie sharing an IMDb ID even with null TVDB", async () => {
        const file = path.join(root, "fixture.db");
        const db = new DatabaseSync(file);
        try {
            db.exec("INSERT INTO anime VALUES (128979,22,33,41217,'TV','tt8714784',318966,8,'show',1);" +
                "INSERT INTO anime VALUES (NULL,23,34,NULL,'MOVIE','tt8714784',NULL,9,'movie',NULL)");
        } finally { db.close(); }
        offer("v2026.12.02", await fs.readFile(file));
        const rows = await loadKanso(root);
        expect(catalogIndex([{ ...row(128979, 41217), mal_id: 22 }], [parent(1)], {}, rows)
            .get("series:128979")).toBe("kitsu:41217");
    });

    it("accepts a smaller release and falls back to it if the next release is unusable", async () => {
        const file = path.join(root, "fixture.db");
        const db = new DatabaseSync(file);
        try {
            db.exec("INSERT INTO anime VALUES (7,8,9,10,'TV','tt1234568',11,12,'show',1)");
            offer("v2026.12.01", await fs.readFile(file));
            db.exec("DELETE FROM anime");
        } finally { db.close(); }
        expect(await loadKanso(root)).toHaveLength(2);
        offer("v2026.12.02");
        expect(await loadKanso(root)).toHaveLength(1);
        offer("v2026.12.03", await fs.readFile(file));
        expect(await loadKanso(root)).toHaveLength(1);
        expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("fallback v2026.12.02"));
    });

    it("fails safely with no verified copy", async () => {
        network.mockResolvedValueOnce(release("v2026.12.01")).mockResolvedValueOnce(new Response("bad"));
        await expect(loadKanso(root)).rejects.toThrow("checksum mismatch");
        expect(await fs.readdir(dir)).toEqual([]);
    });
});

describe("manual series overrides", () => {
    const rows = [row(199068, 51007, ["tt15660128"]), row(140187, 45312, ["tt2172653"])];
    const parents = [parent(51007, "tt15660128")];
    const correction = "tt2172653";

    it("uses the configured Prince of Tennis II correction without changing earlier seasons", async () => {
        const links = catalogIndex(rows, parents, { "199068": correction });
        expect(links.get("series:199068")).toBe("tt2172653");
        expect(links.get("series:140187")).toBe("kitsu:45312");
        expect(catalogIndex(rows, parents, {}).get("series:199068")).toBe("kitsu:51007");
    });

    it("supports Kitsu and fills missing links before catalog deduplication", () => {
        const links = catalogIndex(rows, parents, {
            "199068": "kitsu:6501",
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
        expect(links.get("series:140187")).toBe(correction);
    });

    it.each(["tvdb:254899", "tt15660128svg", "tt123", "tt0000000", "kitsu:0", "kitsu:12:3", "anilist:1", 42])(
        "rejects unsupported or malformed target %j", id => {
            expect(() => catalogIndex(rows, parents, { "199068": id })).toThrow("overrides.json");
        });

    it.each([null, [], { "01": correction }, { "0": correction }, { "199068": null },
        { "199068": " " }, { "199068": { id: correction } }])(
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

it("validates the local overrides without pinning user preferences", async () => {
    const overrides = await readOverrides(process.cwd());
    expect(() => catalogIndex([row(1, 1)], [parent(1)], overrides)).not.toThrow();
});

it.each([
    [101046, 41018, 344194, 286853, "tt4219142"],
    [101424, 41143, 345377, 308036, "tt8256136"],
] as const)("retains Kitsu for conflicting TVDB parents on AniList %i", (id, kitsu, tvdb, other, imdb) => {
    const links = catalogIndex([{ ...row(id, kitsu), tvdb_id: tvdb }, { ...row(2, 2, imdb), tvdb_id: other }],
        [parent(kitsu, imdb)]);
    expect(links.get("series:" + id)).toBe("kitsu:" + kitsu);
});

it("rejects TMDB conflicts and all-zero IMDb IDs", () => {
    const links = catalogIndex([{ ...row(1, 1), themoviedb_id: { tv: 1 } },
        { ...row(2, 2, "tt1234567"), themoviedb_id: { tv: 2 } }, row(3, 3), row(4, undefined, "tt0000000")],
        [parent(1, "tt1234567"), parent(3, "tt0000000")]);
    expect(links.get("series:1")).toBe("kitsu:1");
    expect(links.get("series:3")).toBe("kitsu:3");
    expect(links.has("series:4")).toBe(false);
});

it("retries interrupted streams", async () => {
    const body = new ReadableStream({ start(controller) { controller.error(new Error("disconnect")); } });
    const network = jest.spyOn(global, "fetch").mockResolvedValueOnce(new Response(body))
        .mockResolvedValueOnce(new Response("[]"));
    jest.spyOn(global, "setTimeout").mockImplementation(((cb: () => void) => { cb(); return 0; }) as any);
    await expect(downloadMappings()).resolves.toEqual([]);
    expect(network).toHaveBeenCalledTimes(2);
});

it("guards coverage and populated filters across year rollover", () => {
    const prev = { ids: {}, conflicts: 0, catalogs: { "year/2026/movie": 9, "season/2026/FALL/movie": 2 }, coverage: 90 };
    const next = { ...prev, coverage: 87, catalogs: { "year/2026/movie": 9, "season/2027/FALL/movie": 0 } };
    expect(regressions(next, prev)).toEqual([]);
    expect(regressions({ ...next, coverage: 86.99 }, prev)).toHaveLength(1);
    expect(regressions({ ...next, coverage: 70 })).toHaveLength(1);
    expect(regressions({ ...next, catalogs: { "year/2026/movie": 0 } }, prev)).toHaveLength(1);
});

it.each(["fribb", "parents"] as const)("accepts smaller %s updates, revalidates ETags and rejects unusable replacements", async provider => {
    const fs = require("fs").promises;
    const path = require("path");
    const root = await fs.mkdtemp(path.join(require("os").tmpdir(), "mapping-test-"));
    try {
        const rows = Array.from({ length: 10 },
            (_, n) => provider === "fribb" ? row(n + 1, n + 1) : parent(n + 1));
        const network = jest.spyOn(global, "fetch").mockResolvedValueOnce(new Response(JSON.stringify(rows), { headers: { etag: '"one"' } }))
            .mockResolvedValueOnce(new Response(null, { status: 304 }))
            .mockResolvedValueOnce(new Response(JSON.stringify(rows.slice(0, 3))))
            .mockResolvedValueOnce(new Response("[]"))
            .mockResolvedValueOnce(new Response(JSON.stringify([{ kitsu_id: 1 }])))
            .mockResolvedValueOnce(new Response("bad"));
        jest.spyOn(console, "warn").mockImplementation(() => {});
        const copy = await dataset(root, provider);
        await saveVerified(root, provider, copy);
        expect((await dataset(root, provider)).mode).toBe("unchanged");
        expect(network.mock.calls[1][1]?.headers).toEqual({ "If-None-Match": '"one"' });
        const smaller = await dataset(root, provider);
        expect(smaller.mode).toBe("downloaded");
        expect(smaller.rows).toHaveLength(3);
        await saveVerified(root, provider, smaller);
        for (let attempt = 0; attempt < 2; attempt++) {
            expect(await dataset(root, provider)).toMatchObject({ mode: "fallback", rows: smaller.rows });
        }
        await saveVerified(root, provider, { ...copy, digest: "bad" });
        await expect(dataset(root, provider)).rejects.toThrow();
        expect(network.mock.calls[5][1]?.headers).toEqual({});
    } finally { await fs.rm(root, { recursive: true, force: true }); }
});
