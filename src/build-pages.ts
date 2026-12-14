import { buildPages } from "./pagination";
import { prepareCurrentYear } from "./current-year";

export async function buildAllPages(root = process.cwd(), today = new Date()) {
    await prepareCurrentYear(root, today);
    return buildPages({ root });
}

if (require.main === module) buildAllPages()
    .then(result => console.log("Built AniList catalogs", result))
    .catch(error => { console.error(error); process.exitCode = 1; });
