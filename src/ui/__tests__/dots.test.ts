import { dotRows, DOTS_PER_ROW } from '../controls';

describe('dotRows', () => {
  it('keeps every daily goal the app offers within the row limit', () => {
    for (const goal of [1, 3, 5, 10]) {
      const rows = dotRows(goal);
      expect(rows.reduce((a, b) => a + b, 0)).toBe(goal);
      expect(Math.max(...rows)).toBeLessThanOrEqual(DOTS_PER_ROW);
    }
  });

  it('splits into even rows', () => {
    expect(dotRows(3)).toEqual([3]);
    expect(dotRows(5)).toEqual([5]);
    expect(dotRows(10)).toEqual([5, 5]);
    expect(dotRows(7)).toEqual([4, 3]);
    expect(dotRows(0)).toEqual([0]);
  });
});
