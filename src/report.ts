import { promises as fs } from "fs";
import path from "path";
import { catalogFiles } from "./catalog-files";
import type { CatalogLinks } from "./mappings";
import type { Decisions } from "./identity";

type Baseline = {
    ids: Record<string, string | null>;
    catalogs: Record<string, number>;
    coverage: number;
    conflicts: number;
    kanso: number;
};

export async function previousBuild(root: string): Promise<Baseline | undefined> {
    try {
        const data = JSON.parse(await fs.readFile(path.join(root, ".cache/verified/baseline.json"), "utf8"));
        if (!data.ids || !data.catalogs || !Number.isFinite(data.coverage) || !Number.isInteger(data.kanso))
            throw new Error("Invalid mapping baseline");
        return data;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
}

export function regressions(current: Baseline, previous?: Baseline) {
    const errors: string[] = [];
    // A missing Actions cache must not disable the coverage safeguard.
    if (current.coverage + 3 + 1e-9 < (previous?.coverage ?? 100 * 7251 / 8187))
        errors.push("Mapping coverage fell by more than 3 percentage points");
    for (const [key, count] of Object.entries(previous?.catalogs ?? {})) {
        if (count > 0 && current.catalogs[key] === 0) errors.push("Previously populated catalog is empty: " + key);
        if (count > 0 && key.startsWith("year/") && !(key in current.catalogs)) errors.push("Missing archive: " + key);
    }
    return errors;
}

export async function report(root: string, year: number, links: CatalogLinks, decisions: Decisions,
    previous: Baseline | undefined, kanso: number, datasets: Record<string, string>) {
    const titles = new Map<string, string>();
    const ids: Baseline["ids"] = {}, catalogs: Baseline["catalogs"] = {};
    const errors: string[] = [];
    for (const { relative, type, data } of await catalogFiles(root)) {
        const filter = path.basename(relative, ".json");
        if (!filter.startsWith("genre=")) continue; // Defaults duplicate a filtered list.
        const label = filter.slice(6);
        const variant = /^\d{4}$/.test(label) ? "year/" + label : "season/" + year + "/" + label;
        const output = new Set<string>();
        for (const meta of data.metas) {
            const key = type + ":" + meta.id.slice(8);
            titles.set(key, meta.name);
            ids[key] = links.get(key) ?? null;
            if (ids[key]) output.add(ids[key]!);
        }
        catalogs[variant + "/" + type] = output.size;
        if (data.metas.length >= 10 && !output.size)
            errors.push("All titles unmapped in " + relative);
    }
    const totals: Record<string, number> = {};
    const entries = [...titles].map(([key, title]) => {
        const id = ids[key];
        const detail = decisions.get(key) ?? (id ? { source: "Kitsu" } :
            { source: "Unmapped", reason: links.has(key) ? "Ambiguous Kitsu ID" : "No eligible mapping" });
        totals[detail.source] = (totals[detail.source] ?? 0) + 1;
        const [type, number] = key.split(":");
        return { key, type, anilistId: Number(number), title, id, ...detail };
    });
    const changes = previous ? [...new Set([...Object.keys(previous.ids), ...titles.keys()])]
        .filter(key => previous.ids[key] !== ids[key])
        .map(key => ({ key, before: previous.ids[key], after: ids[key] })) : [];
    const mapped = entries.filter(e => e.id).length;
    const conflicts = entries.filter(e => e.reason && /conflict|ambiguous|movie association/i.test(e.reason)).length;
    const coverage = entries.length ? 100 * mapped / entries.length : 0;
    const baseline = { ids, catalogs, coverage, conflicts, kanso };
    errors.push(...regressions(baseline, previous));
    const warning = previous && conflicts > previous.conflicts + Math.max(5, previous.conflicts * 0.25)
        ? "Warning - mapping conflicts have increased significantly" : "";
    const summary = [
        "## Anime mapping report",
        mapped + " of " + entries.length + " titles mapped (" + coverage.toFixed(2) + "%) before deduplication.",
        previous ? changes.length + " ID or membership changes since the previous verified build." : "First verified baseline pending.",
        conflicts + " conflicts or ambiguous matches.", warning,
        ...Object.entries(totals).map(([name, count]) => "- " + name + " — " + count),
        ...Object.entries(datasets).map(([name, value]) => "- " + name + " — " + value),
        ...errors,
    ].join("\n") + "\n";
    const dir = path.join(root, ".cache", "report");
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, "mappings.json"), JSON.stringify({ datasets, totals, coverage, conflicts,
        catalogs, errors, changes, entries }, null, 2));
    console.log(summary);
    if (root === process.cwd() && process.env.GITHUB_STEP_SUMMARY) await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
    if (errors.length) throw new Error(errors.join("\n"));
    return baseline;
}
