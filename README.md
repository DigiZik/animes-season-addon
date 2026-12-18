# Anime Seasons

<img src="logo.png" alt="Anime Seasons logo" width="180">

Browse anime by season or year using catalogs sourced from [AniList](https://anilist.co/). GitHub Pages serves one manifest for AIOMetadata with Kitsu IDs and selected IMDb series IDs.

[![Publish catalogs](https://github.com/DigiZik/animes-season-addon/actions/workflows/update.yaml/badge.svg)](https://github.com/DigiZik/animes-season-addon/actions/workflows/update.yaml)

## Install in AIOMetadata

1. Open **Catalogs** and add a **Custom Manifest**.
2. Paste the paginated manifest URL.

   ```text
   https://digizik.github.io/animes-season-addon/paginated/manifest.json
   ```

3. Select the catalogs you want and save your configuration.

Movies always use Kitsu IDs. Most series use Kitsu IDs so AIOMetadata can apply its own mappings. The addon supplies IMDb IDs for selected series with missing associations. AIOMetadata controls episode ordering and stream IDs.

**Migrating from an older import?** Refresh the paginated manifest and clear the affected catalog cache. Replace any old root or separate TVDB import with the URL above. Saved library and watch history associations may change when IDs change. The addon does not migrate them.

## Browse the catalogs

Series include AniList `TV` and `ONA`, including web releases such as donghua. Movies use separate `MOVIE` catalogs. TV shorts, specials, OVAs and music are excluded.

| Catalog | Default | Filter options |
| --- | --- | --- |
| **Anime Seasons** | Current season of the current year | Winter, Spring, Summer, Fall |
| **Anime Years** | Current calendar year | Current year back to 2001 |

IDs are `anime_seasons_series`, `anime_seasons_movie`, `anime_years_series` and `anime_years_movie`. Users of the former catalog IDs must refresh their imported manifest and reselect the catalogs.

AniList supplies season membership. Anime Seasons uses trending order; Anime Years uses overall popularity across all four seasons, including the current year. Annual lists remove duplicate output IDs. A year indicates season membership; a series may have debuted earlier.

Refreshes fetch every AniList page once per year with adult titles excluded, then split movies, series and seasons locally. Entries without season membership are excluded. AniList may classify ecchi as non-adult. Client pagination does not call AniList. Anime Seasons offers seasons for the current year only.

The default-season calendar uses UTC dates: January–March for Winter, April–June for Spring, July–September for Summer, and October–December for Fall. December stays in Fall; January selects Winter of the new year. Season options always appear in Winter, Spring, Summer, Fall order.

### Live catalog JSON

Open the [live manifest](https://digizik.github.io/animes-season-addon/paginated/manifest.json) to see the catalog IDs and supported filters. Use the links below to inspect the titles served by GitHub Pages.

| Catalog | Series | Movies |
| --- | --- | --- |
| Current season | [Series JSON](https://digizik.github.io/animes-season-addon/paginated/catalog/series/anime_seasons_series.json) | [Movie JSON](https://digizik.github.io/animes-season-addon/paginated/catalog/movie/anime_seasons_movie.json) |
| Current year | [Series JSON](https://digizik.github.io/animes-season-addon/paginated/catalog/series/anime_years_series.json) | [Movie JSON](https://digizik.github.io/animes-season-addon/paginated/catalog/movie/anime_years_movie.json) |

Find a title by `name` in the `metas` array. Its `id` is the Kitsu or IMDb ID the addon sends to AIOMetadata. Each page contains up to 100 titles. For example, [the next page of current-year series](https://digizik.github.io/animes-season-addon/paginated/catalog/series/anime_years_series/skip=100.json) starts at `skip=100`. Increase the offset by 100 until `metas` is empty.

### Automatic year options in AIOmetadata

The paginated manifest leaves Anime Years options open. AIOmetadata discovers years from a small `genres` field on the first title of the unfiltered year catalog. All years from 2001 through the refreshed year have static pages. Seasons keep explicit options.

Existing imports must be removed and re-imported once to discard saved year options. Later years can appear without another import after AIOmetadata refreshes its discovery cache (up to seven days, plus client caching). Inferred years appear oldest first. An empty current-year list temporarily has no discoverable options. Some clients may show these year labels as the first title's genres; clients requiring explicit manifest options may not show a year selector.

Both manifests leave year options open. The builder generates the archive range in memory from 2001 through the last refreshed year. Only the paginated manifest is published.

## Updates

The source `manifest.json` defines the release version. Change it manually for a release. Daily updates and season or year rollovers keep the published manifest stable, including the catalog IDs and URLs. Existing imports continue to use the same endpoints.

A current-year workflow refresh fetches the current year once and derives all four seasons. At year rollover it also finalizes the previous year. Older years keep their committed data until a manual history refresh. Trending is a snapshot at refresh time.

Every Pages build checks Fribb, TheBeastLT and the latest stable Kanso release concurrently. For Fribb and TheBeastLT, the build sends conditional requests when a verified copy and ETag are available. An HTTP 304 response reuses that copy. Transient network failures, including interrupted response bodies, get one retry. A failed update can use the previous validated dataset. If neither is usable, publication stops. The workflow skips deployment when the published content digest matches the verified build. If fetching, building or validation fails, publishing stops and the previous Pages deployment stays online.

### Mapping reports and safeguards

Open the workflow run summary for provider status, coverage, conflicts and changes since the last verified build. Download the **mapping-report** artifact within 14 days and search `mappings.json` by title or numeric `anilistId`. Each entry includes the resolved `id` (null if unmapped), source and any recorded rejection. Counts are per unique source title before pagination and parent deduplication. The report stays outside the Pages site. Locally, open `.cache/report/mappings.json` after a build.

All three databases can grow or shrink without a fixed file-size cap, minimum row count or percentage cutoff. For example, a release with 30% fewer entries can pass if the mappings are usable and the resulting catalogs pass verification.

Fribb must provide an unambiguous AniList-to-Kitsu mapping. TheBeastLT must provide a valid Kitsu-to-IMDb series mapping with a positive season. Kanso must pass release checksum, SQLite integrity, schema and show-candidate checks. The JSON caches use locally computed SHA-256 checksums. Kanso uses the digest and byte count published with each release.

If a provider is unavailable or its data is invalid, the build tries that provider's verified cache. A catalog regression after resolving valid inputs stops publication and leaves the last deployment online. The next build checks all three sources again.

Publication stops if mapping coverage drops more than three percentage points from the previous verified build (88.57% reference on a cold start), a populated filter becomes empty in the same year, or a list of at least ten titles loses all mappings. A new year can start with empty seasons. An increase in ambiguous or conflicting matches above both five titles and 25% produces a warning. Review upstream changes and the report before adjusting these thresholds.

## Troubleshooting

| Problem | What to check |
| --- | --- |
| Only one page of titles appears | Use the paginated manifest and an AIOmetadata page size of at most 100. Refresh the AIOmetadata catalog cache and client view. |
| Titles don’t match the latest catalog | In AIOmetadata’s dashboard, use **Operations → Cache Management → Clear by ID** and preview the affected catalog ID before clearing it. Then reload the catalog in your client. |
| Anime Years asks for a year | Refresh the imported manifest and clear any selected filter. |
| Fewer titles than AniList | Refreshes exclude adult and unseasoned titles. Titles without a usable mapping are omitted. Shared IDs appear once per list. AIOMetadata may apply additional filters. |
| Artwork, details or playback are missing | Check AIOMetadata’s Kitsu mapping, selected metadata provider and stream compatibility settings. The catalog includes fallback titles, posters and years when available. |
| An update fails | Check the repository’s **Actions** tab. The last successful deployment remains available. |

## Host your own fork

Only follow these steps if you want to publish your **own copy**. The installation URL above already works without forking.

1. Fork this repository and enable GitHub Actions. Keep `main` as the default branch.
2. Under **Settings → Pages → Build and deployment**, select **GitHub Actions** as the source.
3. Under **Actions**, run **Update catalogs and publish Pages**. Enable **Refresh AniList data** for a current-year update, or **Refresh all years from 2001** for history; otherwise the run publishes committed inputs.
4. After deployment succeeds, replace `digizik` in the manifest URL above with your GitHub username.

Successful refreshes commit changed AniList inputs as `github-actions[bot]`. A push to `main` publishes committed inputs without refreshing AniList. Make sure branch rules permit the workflow to push, and pull `main` before editing because a refresh may have added commits.

### Pagination

Responses contain up to **100 titles** and support every integer offset. Keep AIOmetadata’s `CATALOG_LIST_ITEMS_SIZE` at **100 or below**; 20, 50 and 100 are covered by pagination tests. Recreate AIOmetadata’s container after changing its environment; no Pages rebuild is needed.

<details>
<summary>How pagination works</summary>

Source catalogs are indented for readability. Published responses use compact JSON. The builder checks exact file bytes against its size budget before generating pages.

The export supports normal first pages, explicit `skip=0`, integer offsets and both `skip`/`genre` parameter orders. For `N` titles, offsets through `N + 99` include empty terminal responses for client steps up to 100. Unsupported filters or offsets beyond the generated range may return 404. Overlapping responses are separate files because GitHub Pages serves static JSON.

</details>

<details>
<summary>How IDs and fallback metadata work</summary>

The builder matches AniList IDs and media types against Fribb. It skips ambiguous or shared Kitsu IDs. For series with both Kitsu and IMDb associations, it sends Kitsu so AIOMetadata can apply your IMDb preference.

If Fribb lacks an IMDb ID, the builder checks TheBeastLT for a single IMDb parent with a positive season number. It retains Kitsu for ambiguous, movie or conflicting associations, including conflicting TVDB or TMDB parent IDs. When Fribb has no Kitsu ID, a single unambiguous Fribb series IMDb ID can still qualify. The first ranked occurrence of each output ID wins within each list before pagination. Titles, artwork and years come from AniList.

</details>

### Kanso fallback

Kanso supplies only IMDb series IDs when Fribb and TheBeastLT lack a parent. Existing Kitsu matches require agreement on AniList, MAL, Kitsu and media type between Fribb and Kanso. The builder rejects season zero, movie associations and conflicting identifiers. TVDB and TMDB IDs are used for validation only.

Without a Kitsu match, Kanso must also match one of the ten independently reviewed AniList/TVDB/IMDb combinations in [src/kanso.ts](src/kanso.ts). The builder ignores the known incorrect Idol Land PriPara association with `tt3803820`.

### Automatic Kanso updates

On each build, the updater requests [the latest release](https://github.com/Kanso-Project/database.anime.kanso/releases/latest) and checks the tag, asset size and GitHub SHA-256 digest for `anime_mappings.db`. It downloads the database only when a matching verified copy is unavailable. It checks SQLite integrity, required columns and usable show records before promoting the download. No version edits or additional runtime requests are needed.

The local cache in `.cache/kanso/` retains the current database and one backup. GitHub Actions restores the cache before building and saves changes after Pages verification. If an update fails, the build logs a warning and uses the last verified copy that still passes validation. If none is available, publication stops and the previous site stays online. Database files stay out of the published site. Updates run on pushes to main and workflow dispatches. An external scheduler can dispatch the workflow with `refresh_catalogs` enabled. Forks need their own scheduler for automatic AniList refreshes.

## Manual series overrides

Edit [overrides.json](overrides.json) to correct individual series. Use the numeric AniList ID as the key and supply an IMDb ID (`tt2172653`) or Kitsu ID (`kitsu:6501`) as the value, one pair per line. For example, `"206215": "tt11379008"` maps season 7 to its parent. The build rejects TVDB IDs and malformed IDs.

The builder applies overrides after automatic mapping and before deduplication. They affect every list containing the series and leave movies unchanged. A build warning flags overrides that already match upstream data. Remove an entry to restore automatic mapping, or use `{}` to disable all overrides. Rebuild the site to apply changes. Episode numbering and playback still depend on AIOMetadata.

## Development

Use Node.js 24:

```sh
npm ci
npm test
npm run build:pages
npm run verify:ids
npm run verify:pages
```

`npm start` refreshes the current year; `npm start -- --history` refreshes all years from 2001. History refreshes are slower and restart from the beginning if they fail. Both modes finish their requested fetches before replacing catalog sources. Daily refreshes update catalog files without rewriting either manifest. The tracked `refresh-state.json` records the UTC year and season and changes only at rollover. It stays out of the published site. The workflow commits changed catalogs and this state together.

The Pages build validates the committed sources and writes `.pages/` without modifying source files. The only public manifest is `/paginated/manifest.json`. Verification reuses the mapping snapshot from `.cache/catalog-mappings.json`. Successful Pages verification saves the JSON datasets and coverage baseline to `.cache/verified/`. The build enforces the 1 GB Pages artifact limit. See [performance results](docs/performance.md).

## Credits

- [Fribb](https://github.com/Fribb/anime-lists) — AniList, Kitsu and IMDb associations.
- [Kanso](https://github.com/Kanso-Project/database.anime.kanso/releases/latest) — IMDb parent fallback.
- [TheBeastLT](https://github.com/TheBeastLT/stremio-kitsu-anime/blob/master/static/data/imdb_mapping.json) — supplementary Kitsu to IMDb season mappings.
- [victorgveloso/animes-season-addon](https://github.com/victorgveloso/animes-season-addon) — original addon and historical catalogs.
- [AniList](https://anilist.co/) — anime data and season membership.
- [AIOmetadata](https://github.com/cedya77/aiometadata) and [Stremio](https://www.stremio.com/) — metadata integration and addon protocol.

The package declares the ISC license. Provider data remains subject to its own terms.
