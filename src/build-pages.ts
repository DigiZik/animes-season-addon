import { loadKanso } from "./kanso";
import { promises as fs } from "fs";
import path from "path";
import { downloadDatasets, catalogIndex, readOverrides, snapshot } from "./mappings";
import { buildPages } from "./pagination";
import { prepareCurrentYear } from "./current-year";

export async function buildAllPages(root = process.cwd(), today = new Date()) {
    await prepareCurrentYear(root, today);
    const overrides = await readOverrides(root);
    const [datasets, kanso] = await Promise.all([downloadDatasets(), loadKanso(root)]);
    const rows = { ...datasets, kanso };
    const links = catalogIndex(rows.fribb, rows.parents, overrides, kanso);
    const file = snapshot(root);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify(rows));
    return buildPages({ root, links });
}

if (require.main === module) buildAllPages()
    .then(result => console.log("Built AIOMetadata catalogs", result))
    .catch(error => { console.error(error); process.exitCode = 1; });
