import { downloadParents } from "./kanso";
import { buildPages } from "./pagination";
import { prepareCurrentYear } from "./current-year";

export async function buildAllPages(root = process.cwd(), today = new Date(), parents?: ReadonlyMap<string, string>) {
    await prepareCurrentYear(root, today);
    return buildPages({ root, parents: parents ?? await downloadParents(root) });
}

if (require.main === module) buildAllPages()
    .then(result => console.log("Built TVDB and AniList catalogs", result))
    .catch(error => { console.error(error); process.exitCode = 1; });
