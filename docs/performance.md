# GitHub Pages catalog performance

## Kitsu and IMDb export, 16 December 2026

The TV, ONA and movie filter retained 8,187 unique AniList titles. After the Prince of Tennis II override, 6,952 mapped to Kitsu and 289 to IMDb. The remaining 946 had no usable mapping. The 64 lists contained 8,026 cards after deduplication within each list, with 7,099 distinct output IDs across all years.

The verified local build contained 28,060 files totaling 201,125,867 bytes before the workflow digest marker. The earlier build below used a broader set of formats.

## Previous Kitsu export, 16 December 2026

The single Fribb download supplied 10,444 distinct Kitsu IDs for 11,746 unique AniList titles. Across 64 lists, the builder published 11,395 of 12,889 entries. Titles can occur in multiple lists. The builder skips missing and conflicting associations.

The site contained 34,732 files totaling 328,508,525 bytes before the workflow digest marker. Verification checked every offset and both filter orders using the same Fribb snapshot. A separate traversal confirmed that all published IDs used the Kitsu prefix.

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
