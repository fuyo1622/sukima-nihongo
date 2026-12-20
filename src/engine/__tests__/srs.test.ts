import { dueCount } from '../progress';
import { daysLater, isDue, newCard, Rating, reviewCard, reviewDay, type CardState } from '../srs';

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();

/** A card answered correctly twice: in review, two days out. */
function reviewedAt(now: number): CardState {
  const learning = reviewCard(newCard(now), Rating.Good, now);
  return reviewCard(learning, Rating.Good, now + 10 * 60_000);
}

describe('review days', () => {
  it('change at 04:00, so a late night counts as the evening before', () => {
    expect(reviewDay(at(20, 23, 59))).toBe(reviewDay(at(21, 3, 59)));
    expect(reviewDay(at(21, 4, 0))).toBe(reviewDay(at(20, 23, 0)) + 1);
  });

  it('count calendar days across month ends', () => {
    expect(reviewDay(daysLater(at(31, 12), 1))).toBe(reviewDay(at(31, 12)) + 1);
  });
});

describe('isDue', () => {
  it('makes a review due from the start of its day, not at the time it was scheduled', () => {
    const card = reviewedAt(at(20, 22)); // studied in the evening
    expect(card.scheduled_days).toBeGreaterThanOrEqual(1);
    const dueDay = new Date(card.due);
    const morning = new Date(dueDay.getFullYear(), dueDay.getMonth(), dueDay.getDate(), 7, 30).getTime();
    expect(card.due).toBeGreaterThan(morning); // the exact time is still that evening...
    expect(isDue(card, morning)).toBe(true); // ...but the morning commute can review it
    expect(isDue(card, morning - 4 * 3_600_000)).toBe(false); // 03:30 is still the day before
  });

  it('keeps the exact time for minute steps while learning', () => {
    const now = at(20, 22);
    const learning = reviewCard(newCard(now), Rating.Good, now); // back in about 10 minutes
    expect(learning.scheduled_days).toBe(0);
    expect(isDue(learning, now + 60_000)).toBe(false);
    expect(isDue(learning, learning.due)).toBe(true);
  });

  it('counts tomorrow by calendar day', () => {
    const card = reviewedAt(at(20, 22));
    const cards = { a: card };
    const dueDayStart = reviewDay(card.due);
    // From the morning of the day before it falls due, "tomorrow" includes it.
    const dayBefore = new Date(card.due);
    dayBefore.setDate(dayBefore.getDate() - 1);
    dayBefore.setHours(8, 0, 0, 0);
    expect(reviewDay(dayBefore.getTime())).toBe(dueDayStart - 1);
    expect(dueCount(cards, dayBefore.getTime())).toBe(0);
    expect(dueCount(cards, daysLater(dayBefore.getTime(), 1))).toBe(1);
  });
});
