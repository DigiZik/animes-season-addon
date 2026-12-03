import { monthToSeason, Season, createSortedSeasonList } from '../src/query';

describe('monthToSeason', () => {
    it('should return WINTER for January, February, and March', () => {
      expect(monthToSeason(2)).toBe(Season.WINTER);
      expect(monthToSeason(0)).toBe(Season.WINTER);
      expect(monthToSeason(1)).toBe(Season.WINTER);
    });
  
    it('should return SPRING for April, May, and June', () => {
      expect(monthToSeason(5)).toBe(Season.SPRING);
      expect(monthToSeason(3)).toBe(Season.SPRING);
      expect(monthToSeason(4)).toBe(Season.SPRING);
    });
  
    it('should return SUMMER for July, August, and September', () => {
      expect(monthToSeason(8)).toBe(Season.SUMMER);
      expect(monthToSeason(6)).toBe(Season.SUMMER);
      expect(monthToSeason(7)).toBe(Season.SUMMER);
    });
  
    it('should return FALL for October, November, and December', () => {
      expect(monthToSeason(11)).toBe(Season.FALL);
      expect(monthToSeason(9)).toBe(Season.FALL);
      expect(monthToSeason(10)).toBe(Season.FALL);
    });
  
    it('should throw an error for invalid month values', () => {
      expect(() => monthToSeason(-1)).toThrow('Month must be between 0 and 11');
      expect(() => monthToSeason(12)).toThrow('Month must be between 0 and 11');
    });
  });

  describe.each([...Array(12).keys()])('createSortedSeasonList', (month: number) => {
    let seasons: Season[];
      beforeEach(() => {
        let season = monthToSeason(month);
        seasons = createSortedSeasonList(season);
      });
      it.each([...Array(4).keys()])('should return a list with all seasons in order from %s', (threshold: number) => {
        const m = (month + (3 * threshold)) % 12;
        expect(seasons[threshold]).toEqual(monthToSeason(m));
      });
    });