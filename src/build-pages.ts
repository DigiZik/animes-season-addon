import { promises as fs } from "fs";
import path from "path";
import { downloadMappings, kitsuIndex, snapshot } from "./mappings";
import { buildPages } from "./pagination";
import { prepareCurrentYear } from "./current-year";

export async function buildAllPages(root = process.cwd(), today = new Date()) {
    await prepareCurrentYear(root, today);
    const rows = await downloadMappings();
    const kitsu = kitsuIndex(rows);
    const file = snapshot(root);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify(rows));
    return buildPages({ root, kitsu });
}

if (require.main === module) buildAllPages()
    .then(result => console.log("Built Kitsu catalogs", result))
    .catch(error => { console.error(error); process.exitCode = 1; });
