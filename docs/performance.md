# GitHub Pages catalog performance

## Native AniList export, 14 December 2026

The local build used Node.js 24.12.0 on Windows with the same source catalogs as the previous dual export. Both the complete and paginated routes serve AniList IDs.

| Measurement | Previous dual export | Native export |
| --- | ---: | ---: |
| Mapping downloads per build | 2 | 0 |
| Catalog variants | 128 | 64 |
| Generated files | 67,801 | 37,678 |
| Uncompressed bytes | 622,596,808 | 389,762,581 |

The native export is 37.4% smaller than the dual export. This comparison includes the removal of the second feed. The workflow adds a 65-byte digest marker after verification and skips deployment if the published digest matches.

All 12,889 entries across the 64 source lists survived the build, representing 11,746 unique AniList IDs. A title can appear in several lists. Imported catalog counts can differ when AIOMetadata filters titles or groups them by parent series.

The builder serializes each card once per list and calculates the page size budget before replacing the output. Verification checks all offsets against the source in batches of up to 12 concurrent checks. It compares both filter parameter orders byte for byte.

### Importer check

A local test exercised the AIOMetadata v4.3.1 external catalog parser with published cards, a cached Fribb lookup and stubbed provider calls. Both seasons of *The Apothecary Diaries* resolved to `tt26743760`. The two *Beyond Time’s Gaze* entries retained separate AniList IDs. The *Prince of Tennis II* entry resolved to `tt15660128`. An unmapped movie retained its native ID. This test covers importer routing only. Live metadata, episode ordering and playback depend on the configured AIOMetadata instance.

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
