import { kitsuIndex, downloadMappings } from "../src/mappings";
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
