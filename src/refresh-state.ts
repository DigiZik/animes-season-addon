import { promises as fs } from "fs";
import path from "path";
import { Season, SEASONS } from "./query";

export async function readPeriod(root: string): Promise<{ year: number; season: Season }> {
    const period = JSON.parse(await fs.readFile(path.join(root, "refresh-state.json"), "utf8"));
    if (!Number.isInteger(period?.year) || period.year < 2001 || period.year > 9999 || !SEASONS.includes(period.season))
        throw new Error("Invalid refresh-state.json");
    return period;
}

// Expand the archive range in memory only. The public manifest keeps the filter open.
export async function expandYears(root: string, manifest: any) {
    let years: string[] | undefined;
    for (const catalog of manifest?.catalogs ?? []) {
        if (catalog?.id !== "anime_years_" + catalog?.type) continue;
        const genre = catalog.extra?.find((e: any) => e.name === "genre");
        if (!genre || genre.isRequired || genre.options !== undefined) continue;
        if (!years) {
            const { year } = await readPeriod(root);
            years = Array.from({ length: year - 2000 }, (_, i) => String(year - i));
        }
        genre.options = years;
    }
}
