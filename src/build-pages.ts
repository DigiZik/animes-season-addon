import { loadKanso } from "./kanso";
import { promises as fs } from "fs";
import path from "path";
import { dataset } from "./datasets";
import { previousBuild, report } from "./report";
import type { Decisions } from "./identity";
import { catalogIndex, readOverrides, snapshot } from "./mappings";
import { buildPages } from "./pagination";
import { prepareCurrentYear } from "./current-year";

export async function buildAllPages(root = process.cwd(), today = new Date()) {
    const { year } = await prepareCurrentYear(root, today);
    const overrides = await readOverrides(root);
    const previous = await previousBuild(root);
    let release = "";
    const [fribbCopy, parentCopy, kanso] = await Promise.all([
        dataset(root, "fribb"), dataset(root, "parents"),
        loadKanso(root, Math.ceil(0.9 * Math.max(5774, previous?.kanso ?? 0)),
            (tag, mode) => { release = tag + " (" + mode + ")"; }),
    ]);
    const { rows: fribb, mode: fribbMode, ...fribbInfo } = fribbCopy;
    const { rows: parents, mode: parentMode, ...parentInfo } = parentCopy;
    const decisions: Decisions = new Map();
    const links = catalogIndex(fribb, parents, overrides, kanso, decisions);
    const baseline = await report(root, year, links, decisions, previous, kanso.length, {
        Fribb: fribbMode + ", cached since " + fribbInfo.downloaded,
        TheBeastLT: parentMode + ", cached since " + parentInfo.downloaded,
        Kanso: release,
    });
    const rows = { fribb, parents, kanso, fribbInfo, parentInfo, baseline };
    const file = snapshot(root);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify(rows));
    return buildPages({ root, links });
}

if (require.main === module) buildAllPages()
    .then(result => console.log("Built AIOMetadata catalogs", result))
    .catch(error => { console.error(error); process.exitCode = 1; });
