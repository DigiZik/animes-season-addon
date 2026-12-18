import { expandYears } from "./refresh-state";
import { saveVerified } from "./datasets";
import { isImdb } from "./identity";
import { CatalogLinks, catalogIndex, readOverrides, snapshot } from "./mappings";
import { promises as fs } from "fs";
import path from "path";
import assert from "assert";
import { validateMeta } from "./native-meta";
import { PAGE_SIZE } from "./pagination";

async function parallel(count: number, action: (index: number) => Promise<void>) {
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(12, count) }, async () => {
        while (next < count) await action(next++);
    }));
}

export async function verifyPages(root = process.cwd(), options: { links?: CatalogLinks; output?: string; expectedId?: string } = {}) {
    const pageSize = PAGE_SIZE;
    const output = options.output || path.join(root, ".pages");
    const read = async (relative: string) => JSON.parse(await fs.readFile(path.join(output, relative), "utf8"));
    const original = JSON.parse(await fs.readFile(path.join(root, "manifest.json"), "utf8"));
    await expandYears(root, original);
    let variants = 0;
    let titles = 0;
    const feed = "paginated";
    const manifest = await read("paginated/manifest.json");
    assert.equal(manifest.version, original.version);
    assert(!("lastUpdatedAt" in manifest));
    assert.equal(manifest.id, options.expectedId || "com.digizik.animes-season-addon.paginated");
    assert.deepStrictEqual(manifest.idPrefixes, options.links ? ["kitsu", "tt"] : ["anilist"]);
    assert.deepStrictEqual(original.idPrefixes, ["anilist"]);

    assert.equal(manifest.catalogs.length, original.catalogs.length);
    const entries = await fs.readdir(output);
    for (const retired of ["manifest.json", "catalog", "cinemeta", "tvdb", "grouped", "kitsu"]) {
        assert(!entries.includes(retired), "Retired feed in Pages output: " + retired);
    }
    for (let index = 0; index < original.catalogs.length; index++) {
        const catalog = original.catalogs[index];
        const published = manifest.catalogs[index];
        assert.equal(published.type, catalog.type);
        assert.equal(published.id, catalog.id);
        assert(published.extraSupported.includes("skip"));
        const genre = catalog.extra?.find((extra: any) => extra.name === "genre");
        const discovery = genre && !genre.isRequired && catalog.id === `anime_years_${catalog.type}`;
        const expectedGenre = { ...genre };
        if (discovery) delete expectedGenre.options;
        assert.deepStrictEqual(published.extra.find((extra: any) => extra.name === "genre"), discovery ? expectedGenre : genre);
        const genres = [...(genre?.isRequired ? [] : [undefined]), ...(genre?.options || [])];
        for (const option of genres) {
            const base = `catalog/${catalog.type}/${catalog.id}`;
            const relative = option === undefined ? `${base}.json` : `${base}/genre=${option}.json`;
            const sourceBytes = await fs.readFile(path.join(root, relative));
            const source = JSON.parse(sourceBytes.toString("utf8")).metas;
            for (const meta of source) validateMeta(meta, catalog.type);
            const seen = new Set<string>();
            let expected = source.flatMap((meta: any) => {
                if (!options.links) return [meta];
                const id = options.links.get(catalog.type + ":" + meta.id.slice(8));
                if (id) assert(/^kitsu:[1-9]\d*$/.test(id) || (catalog.type === "series" && isImdb(id)), "Invalid published ID: " + id);
                return id ? [{ ...meta, id }] : [];
            }).filter((meta: any) => {
                const key = `${meta.type}:${meta.id}`;
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
            });
            if (discovery && option === undefined) expected = expected.map((meta: any, index: number) =>
                index === 0 ? { ...meta, genres: genre.options } : meta);
            assert.deepStrictEqual((await read(`${feed}/${relative}`)).metas, expected.slice(0, pageSize));
            const collected: any[][] = [];
            const last = expected.length + pageSize - 1;
            await parallel(last + 1, async skip => {
                const suffix = option === undefined ? `skip=${skip}` : `skip=${skip}&genre=${option}`;
                const body = await fs.readFile(path.join(output, feed, base, suffix + ".json"));
                const page = JSON.parse(body.toString("utf8"));
                assert.deepStrictEqual(page.metas, expected.slice(skip, skip + pageSize), `${relative}, skip=${skip}`);
                if (option !== undefined) {
                    assert(body.equals(await fs.readFile(path.join(output, feed, base, `genre=${option}&skip=${skip}.json`))), "Filter order mismatch: " + relative);
                }
                if (skip % pageSize === 0) collected[skip / pageSize] = page.metas;
            });
            assert.deepStrictEqual(collected.flat(), expected, `Traversal mismatch: ${relative}`);
            variants++;
            titles += expected.length;
        }
    }
    let bytes = 0;
    let files = 0;
    async function measure(directory: string) {
        const entries = await fs.readdir(directory, { withFileTypes: true });
        const subdirs: string[] = [];
        await parallel(entries.length, async index => {
            const entry = entries[index];
            const file = path.join(directory, entry.name);
            if (entry.isDirectory()) subdirs.push(file);
            else {
                if (entry.name === "manifest.json") assert.equal(directory, path.join(output, feed));
                assert(entry.isFile(), `Non-regular published file: ${file}`);
                const size = (await fs.stat(file)).size;
                bytes += size;
                files++;
            }
        });
        for (const dir of subdirs) await measure(dir);
    }
    await measure(output);
    assert(bytes <= 1_000_000_000, "Published site exceeds the GitHub Pages size limit");
    return { catalogs: original.catalogs.length, variants, titles, pageSize, files, bytes };
}

if (require.main === module) fs.readFile(snapshot(process.cwd()), "utf8")
    .then(async data => {
        const { fribb, parents, kanso, fribbInfo, parentInfo, baseline } = JSON.parse(data);
        assert(Array.isArray(kanso) && kanso.length, "Missing Kanso snapshot");
        const root = process.cwd();
        const result = await verifyPages(root, { links: catalogIndex(fribb, parents, await readOverrides(root), kanso) });
        assert(baseline && fribbInfo && parentInfo, "Rebuild Pages before promoting the cache");
        await saveVerified(root, "fribb", { rows: fribb, ...fribbInfo });
        await saveVerified(root, "parents", { rows: parents, ...parentInfo });
        await saveVerified(root, "baseline", baseline);
        return result;
    })
    .then(result => console.log(`Verified AIOMetadata export: ${JSON.stringify(result)}`))
    .catch(error => { console.error(error.message); process.exitCode = 1; });
