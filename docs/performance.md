# GitHub Pages catalog performance

## TVDB parents with AniList fallback, 15 December 2026

The Node.js 24 build downloads one Kanso SQLite file. It published one manifest, four catalogs and 64 variants. The 12,889 source entries yielded 11,519 ranked entries after grouping within each variant. Of these, 7,323 used TVDB IDs and 4,196 used AniList IDs, with 8,054 distinct IDs overall.

Generation produced 34,903 files and 329,489,837 uncompressed bytes before the workflow digest marker. The previous native build used 389,762,581 bytes, including complete copies of the source catalogs. Verification checks every generated offset and both filter orders against the source lists and the same Kanso snapshot.

### Importer check

AIOMetadata v4.3.1's external catalog parser ran in memory against all 11,519 cards. Stubbed metadata calls recorded the requested TVDB IDs. Simulated missing anime mappings exercised native fallback. The TVDB lookups included *Girls und Panzer* (262098), *The Prince of Tennis II* (254899), *Beyond Time’s Gaze* (472119) and *The Apothecary Diaries* (431162). This verifies importer routing only. Actual metadata, episode ordering and playback depend on the configured instance.

### Yearly query comparison

Live-tested on 25 November 2026 with the same adult and format filters. Each yearly request sequence supplied movies, series and all four seasons.

| Year | Yearly requests | Four seasonal sequences | Series | Movies |
| --- | ---: | ---: | ---: | ---: |
| 2026 | 11 | 12 | 453 | 55 |
| 2025 | 12 | 13 | 491 | 79 |
| 2015 | 11 | 13 | 431 | 87 |
| 2005 | 6 | 8 | 222 | 46 |

Membership, types and fallback cards matched exactly in all four comparisons. Yearly queries used 40 requests versus 46 (13.0% fewer). No unseasoned entries appeared in these samples; the refresh excludes them to retain seasonal membership semantics. Ordering was checked against the returned scores: annual lists use popularity, seasonal lists use trending with popularity and ID tie-breakers. Scores are not persisted.

A full 2001–2026 refresh used 248 yearly page requests. The additional 46 seasonal comparison requests are test-only. All 64 refreshed source files retained the same titles and fallback metadata as the prior commit; only ordering changed.
