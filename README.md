# Anime Seasons

<img src="logo.png" alt="Anime Seasons logo" width="180">

Browse anime by season or year using catalogs sourced from [AniList](https://anilist.co/). GitHub Pages serves TVDB series parents and native AniList fallback IDs for AIOMetadata.

[![Publish catalogs](https://github.com/DigiZik/animes-season-addon/actions/workflows/update.yaml/badge.svg)](https://github.com/DigiZik/animes-season-addon/actions/workflows/update.yaml)

## Install in AIOMetadata

1. Open **Catalogs** and add a **Custom Manifest**.
2. Paste the paginated manifest URL.

   ```text
   https://digizik.github.io/animes-season-addon/paginated/manifest.json
   ```

3. Select the catalogs you want and save your configuration.

The addon sends mapped series directly to [AIOMetadata’s standard metadata lookup](https://github.com/cedya77/aiometadata/blob/v4.3.1/addon/utils/stremthru.js#L228-L267). Unmapped series and movies enter its anime lookup with native AniList IDs. **Anime Stream Compatibility ID** controls the preferred episode ID format independently. For aired ordering, choose TVDB as the series and anime metadata provider and select Aired Order. Missing or inaccurate mappings can still affect grouping and playback.

**Migrating from an older import?** Refresh the paginated manifest and clear the affected catalog cache. Replace any old root or separate TVDB import with the URL above. Saved library and watch history associations may change when IDs change. The addon does not migrate them.

## Browse the catalogs

Each catalog is available for **series and movies**.

| Catalog | Default | Filter options |
| --- | --- | --- |
| **Anime Seasons** | Current season of the current year | Winter, Spring, Summer, Fall |
| **Anime Years** | Current calendar year | Current year back to 2001 |

IDs are `anime_seasons_series`, `anime_seasons_movie`, `anime_years_series` and `anime_years_movie`. Users of the former catalog IDs must refresh their imported manifest and reselect the catalogs.

AniList supplies season membership. Anime Seasons uses trending order; Anime Years uses overall popularity across all four seasons, including the current year. Annual lists remove duplicate output IDs. A year indicates season membership; a series may have debuted earlier.

Refreshes fetch every AniList page once per year with adult titles excluded, then split movies, series and seasons locally. Entries without season membership are excluded. AniList may classify ecchi as non-adult. Client pagination does not call AniList. Anime Seasons offers seasons for the current year only.

The default-season calendar uses UTC dates: January–March for Winter, April–June for Spring, July–September for Summer, and October–December for Fall. December stays in Fall; January selects Winter of the new year. Season options always appear in Winter, Spring, Summer, Fall order.

### Automatic year options in AIOmetadata

The paginated manifest leaves Anime Years options open. AIOmetadata discovers years from a small `genres` field on the first title of the unfiltered year catalog. All years from 2001 through the refreshed year have static pages. Seasons keep explicit options.

Existing imports must be removed and re-imported once to discard saved year options. Later years can appear without another import after AIOmetadata refreshes its discovery cache (up to seven days, plus client caching). Inferred years appear oldest first. An empty current-year list temporarily has no discoverable options. Some clients may show these year labels as the first title's genres; clients requiring explicit manifest options may not show a year selector.

The repository keeps explicit year options in its source manifest. Only the paginated manifest is published.

## Updates

A current-year workflow refresh fetches the current year once and derives all four seasons. At year rollover it also finalizes the previous year. Older years keep their committed data until a manual history refresh. Trending is a snapshot at refresh time.

Each build downloads one [Kanso mappings database](https://github.com/Kanso-Project/database.anime.kanso/releases/latest). The build stops if the database cannot be downloaded or read. The workflow skips deployment when the published content digest matches the verified build. If fetching, building or validation fails, publishing stops and the previous Pages deployment stays online. There is no seasonal snapshot cache or automatic history refresh.

## Troubleshooting

| Problem | What to check |
| --- | --- |
| Only one page of titles appears | Use the paginated manifest and an AIOmetadata page size of at most 100. Refresh the AIOmetadata catalog cache and client view. |
| Titles don’t match the latest catalog | In AIOmetadata’s dashboard, use **Operations → Cache Management → Clear by ID** and preview the affected catalog ID before clearing it. Then reload the catalog in your client. |
| Anime Years asks for a year | Refresh the imported manifest and clear any selected filter. |
| Fewer titles than AniList | Refreshes exclude adult and unseasoned titles. Each catalog groups matching TVDB parents before pagination. AIOMetadata may apply additional filters. |
| Artwork, details or playback are missing | Check AIOMetadata’s AniList mapping, selected metadata provider and stream compatibility settings. The catalog includes fallback titles, posters and years when available. |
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

For AniList series, the builder looks up `anime.thetvdb_id` by AniList ID. If missing, it joins `tvdb_rules` by MAL ID and uses a unique TVDB parent, including specials. Conflicting IDs at the selected priority fall back to the original AniList ID. AniList determines the movie or series type. Movies always keep their AniList IDs.

Within each list, the first ranked card for a parent supplies the position, title, artwork and year. A sequel title can therefore open the parent show. Kanso season and episode numbers are ignored. AIOMetadata controls episode order and stream IDs. Specials may require enabling season zero in the client.

</details>

## Development

Use Node.js 24:

```sh
npm ci
npm test
npm run build:pages
npm run verify:ids
npm run verify:pages
```

`npm start` refreshes the current year; `npm start -- --history` refreshes all years from 2001. History refreshes are slower and restart from the beginning if they fail. Both modes finish their requested fetches before replacing catalog sources. Changed AniList data updates the source manifest timestamp; identical refreshes do not rewrite it.

The Pages build validates the committed sources and writes `.pages/` without modifying source files. The only public manifest is `/paginated/manifest.json`. Verification reuses the build’s local `.cache/kanso.db`. The build enforces the 1 GB Pages artifact limit. See [performance results](docs/performance.md).

## Credits

- [Kanso](https://github.com/Kanso-Project/database.anime.kanso) — TVDB parent associations.
- [victorgveloso/animes-season-addon](https://github.com/victorgveloso/animes-season-addon) — original addon and historical catalogs.
- [AniList](https://anilist.co/) — anime data and season membership.
- [AIOmetadata](https://github.com/cedya77/aiometadata) and [Stremio](https://www.stremio.com/) — metadata integration and addon protocol.

The package declares the ISC license. Provider data remains subject to its own terms.
