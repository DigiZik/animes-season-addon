import type { TitleType } from "./native-meta";

export enum Season {
    WINTER = "WINTER", // January to March
    SPRING = "SPRING", // April to June
    SUMMER = "SUMMER", // July to September
    FALL = "FALL" // October to December
}

const SEASON_LABELS: Record<Season, string> = { WINTER: "WINTER (Jan - Mar)", SPRING: "SPRING (Apr - Jun)", SUMMER: "SUMMER (Jul - Sep)", FALL: "FALL (Oct - Dec)" };
export const seasonLabel = (season: Season): string => SEASON_LABELS[season];
export function seasonFromLabel(label: string): Season {
    const season = (Object.keys(SEASON_LABELS) as Season[]).find(key => SEASON_LABELS[key] === label);
    if (!season) throw new Error("Invalid season label.");
    return season;
}

export const SEASONS = [Season.WINTER, Season.SPRING, Season.SUMMER, Season.FALL];

/**
 * Convert month to season
 * @param month Month must be between 0 and 11
 */
export function monthToSeason(month: number): Season {
    if (!Number.isInteger(month)) throw new Error("Month must be between 0 and 11");
    if (month >= 0 && month <= 2) return Season.WINTER;
    if (month >= 3 && month <= 5) return Season.SPRING;
    if (month >= 6 && month <= 8) return Season.SUMMER;
    if (month >= 9 && month <= 11) return Season.FALL;
    throw new Error("Month must be between 0 and 11");
}

/**
 * Generate query string for GraphQL based on template and arguments
 * @param year Queried year
 * @param season Queried season
 * @returns The query string
 */
export function query(year: number, season: Season | undefined, format?: TitleType, page = 1): string{
    if (!Number.isSafeInteger(page) || page < 1) throw new Error("Invalid AniList page.");
    if (year < 2000 || year > (new Date()).getUTCFullYear()) throw new Error("Year must be between 2000 and now");
    const formatFilter = format === "movie" ? "format:MOVIE" : format === "series" ?
        "format_in:[TV,TV_SHORT,OVA,SPECIAL,ONA]" : "format_in:[MOVIE,TV,TV_SHORT,OVA,SPECIAL,ONA]";
    return `query {
        Page(perPage: 50, page: ${page}) {
          pageInfo { hasNextPage }
          media(seasonYear:${year}, ${season ? `season:${season}, ` : ""}sort:[POPULARITY_DESC,ID_DESC], type:ANIME, isAdult:false, ${formatFilter}) {
            id
            ${season ? "" : "season trending popularity"}
            format
            isAdult
            title {
              romaji
              english
            }
            startDate { year }
            coverImage {
              large
            }
          }
        }
      }`
}
