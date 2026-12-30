import { ALL_ITEMS, getItem, ITEMS_BY_TYPE } from '../../content';
import type { Level } from '../../content/types';
import { abilityForLevel, abilityFromTheta, applyFeedback, DEFAULT_ABILITY, updateAbility, type Ability } from '../adaptive';
import { makeStep } from '../exercises';
import {
  applyAnswer,
  bestStreak,
  completeBlock,
  currentStreak,
  dayKey,
  emptyProgress,
  giveFeedback,
  levelProgress,
  weakItems,
  withStart,
  type DayStat,
  type ProgressData,
} from '../progress';
import { mulberry32 } from '../random';
import { answerStep, createSession, type Session } from '../session';
import { gradeFor, Rating, reviewCard, State } from '../srs';

const NOW = new Date(2026, 8, 24, 8, 0).getTime();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const item = getItem('v:学生:がくせい')!;
const check = makeStep(item, 'vocab_reading', 'check', 's1', mulberry32(1));

describe('applyAnswer', () => {
  it('schedules a correctly answered new item and raises ability', () => {
    const p = applyAnswer(emptyProgress(abilityForLevel('N5')), check, { choice: 0, correct: true, ms: 2000, at: NOW }, false, NOW);
    const card = p.cards[item.id];
    expect(card.state).not.toBe(State.New);
    expect(card.due).toBeGreaterThan(NOW);
    expect(p.ability.theta.vocab).toBeGreaterThan(abilityForLevel('N5').theta.vocab);
    expect(p.days[dayKey(NOW)]).toMatchObject({ answers: 1, correct: 1, newItems: 1 });
  });

  it('brings a missed item back soon and lowers ability', () => {
    const start = emptyProgress(abilityForLevel('N5'));
    const p = applyAnswer(start, check, { choice: 1, correct: false, ms: 2000, at: NOW }, false, NOW);
    expect(p.cards[item.id].due).toBeLessThan(NOW + HOUR);
    expect(p.ability.theta.vocab).toBeLessThan(start.ability.theta.vocab);
  });

  it('schedules tested-out items further out than normal ones', () => {
    const start = emptyProgress(abilityForLevel('N5'));
    const answer = { choice: 0, correct: true, ms: 2000, at: NOW };
    const normal = applyAnswer(start, check, answer, false, NOW);
    const known = applyAnswer(start, check, answer, true, NOW);
    expect(known.cards[item.id].due).toBeGreaterThan(normal.cards[item.id].due);
  });

  it('treats retries as practice only', () => {
    const start = emptyProgress();
    const p = applyAnswer(start, { ...check, role: 'retry' }, { choice: 0, correct: true, ms: 2000, at: NOW }, false, NOW);
    expect(p.cards[item.id]).toBeUndefined();
    expect(p.ability).toBe(start.ability);
    expect(p.days[dayKey(NOW)].answers).toBe(1);
  });

  it('schedules inflection lessons without moving any ability', () => {
    const start = emptyProgress(abilityForLevel('N3'));
    const lesson = getItem('i:n5-te-tte')!;
    const step = makeStep(lesson, 'inflect_form', 'check', 's1', mulberry32(1));
    const missed = applyAnswer(start, step, { choice: null, correct: false, ms: 2000, at: NOW }, false, NOW);
    expect(missed.cards[lesson.id].due).toBeLessThan(NOW + HOUR);
    expect(missed.ability).toBe(start.ability);
    // Extra drills on the same lesson count as answers, but the first answer has set the schedule.
    const drilled = applyAnswer(missed, { ...step, role: 'drill' }, { choice: 0, correct: true, ms: 2000, at: NOW }, false, NOW);
    expect(drilled.cards).toBe(missed.cards);
    expect(drilled.days[dayKey(NOW)]).toMatchObject({ answers: 2, correct: 1, newItems: 1 });
  });

  it('does not treat a very long answer as slow: the learner was probably interrupted', () => {
    const start = emptyProgress(abilityForLevel('N5'));
    const quick = applyAnswer(start, check, { choice: 0, correct: true, ms: 2000, at: NOW }, false, NOW);
    const slow = applyAnswer(start, check, { choice: 0, correct: true, ms: 20_000, at: NOW }, false, NOW);
    const interrupted = applyAnswer(start, check, { choice: 0, correct: true, ms: 5 * 60_000, at: NOW }, false, NOW);
    expect(slow.cards[item.id].difficulty).toBeGreaterThan(quick.cards[item.id].difficulty);
    expect(interrupted.cards[item.id].difficulty).toBeCloseTo(quick.cards[item.id].difficulty);
  });

  it('lists recently missed items as weak, but not ones answered well', () => {
    const other = getItem('v:先生:せんせい')!;
    const otherCheck = makeStep(other, 'vocab_reading', 'check', 's2', mulberry32(2));
    let p = emptyProgress(abilityForLevel('N5'));
    p = applyAnswer(p, check, { choice: null, correct: false, ms: 2000, at: NOW }, false, NOW);
    p = applyAnswer(p, otherCheck, { choice: otherCheck.answer!, correct: true, ms: 2000, at: NOW }, false, NOW);
    expect(weakItems(p.cards, NOW).map((i) => i.id)).toEqual([item.id]);
  });

  it('ignores intro cards', () => {
    const start = emptyProgress();
    const intro = makeStep(item, 'intro', 'intro', 's0', mulberry32(1));
    expect(applyAnswer(start, intro, { choice: null, correct: true, ms: 0, at: NOW }, false, NOW)).toBe(start);
  });
});

describe('gradeFor', () => {
  it('maps multiple-choice answers to FSRS grades', () => {
    expect(gradeFor(false, 1000, 8000, false)).toBe(Rating.Again);
    expect(gradeFor(true, 1000, 8000, true)).toBe(Rating.Easy);
    expect(gradeFor(true, 12_000, 8000, false)).toBe(Rating.Hard);
    expect(gradeFor(true, 1000, 8000, false)).toBe(Rating.Good);
    expect(gradeFor(true, 120_000, 8000, false)).toBe(Rating.Good);
  });
});

describe('adaptive ability', () => {
  it('moves up with correct answers and down with mistakes', () => {
    const a = abilityForLevel('N4');
    expect(updateAbility(a, 'grammar', 400, 1).theta.grammar).toBeGreaterThan(a.theta.grammar);
    expect(updateAbility(a, 'grammar', 400, 0).theta.grammar).toBeLessThan(a.theta.grammar);
    expect(updateAbility(a, 'grammar', 400, 1).n.grammar).toBe(1);
  });

  it('responds to "too easy" and "too hard" feedback', () => {
    const a = abilityForLevel('N4');
    const easy = applyFeedback(a, ['vocab'], 'easy');
    const hard = applyFeedback(a, ['vocab'], 'hard');
    expect(easy.theta.vocab).toBe(a.theta.vocab + 40);
    expect(easy.pace).toBeGreaterThan(a.pace);
    expect(hard.theta.vocab).toBe(a.theta.vocab - 40);
    expect(hard.pace).toBeLessThan(a.pace);
    expect(easy.theta.kanji).toBe(a.theta.kanji);
  });

  it('starts at the beginning of a stated level, and never below the level the test found', () => {
    expect(DEFAULT_ABILITY.start).toBe(0);
    expect(abilityForLevel('N5').start).toBe(150);
    expect(abilityForLevel('N1').start).toBe(800);
    expect(abilityFromTheta(400).start).toBe(350);
    expect(abilityFromTheta(340).start).toBe(220);
    expect(abilityFromTheta(100).start).toBe(0);
  });

  it('moves the start down, for good, when the learner keeps missing the questions of a level', () => {
    const answers = (a: Ability, n: number, score: number) => {
      for (let i = 0; i < n; i++) a = updateAbility(a, 'vocab', 360, score);
      return a;
    };
    const start = abilityForLevel('N4');
    expect(answers(start, 5, 0).start).toBe(350); // a bad first block proves nothing yet
    const low = answers(start, 12, 0);
    expect(low.start).toBeLessThan(350);
    expect(low.start).toBeGreaterThanOrEqual(150);
    expect(answers(low, 60, 1).start).toBe(low.start);
    expect(answers(abilityForLevel('N5'), 60, 0).start).toBe(150); // never back to the kana
    expect(answers(DEFAULT_ABILITY, 60, 0).start).toBe(0);
  });
});

describe('end-of-block feedback', () => {
  const settings = {
    difficultyMode: 'auto' as const,
    manualLevel: 'N5' as const,
    focus: { vocab: true, kanji: true, grammar: true, inflection: true },
  };
  const finished = (mode: Session['mode']) =>
    answerStep(createSession('s', mode, [check], NOW), check.id, { choice: 0, correct: true, ms: 1000, at: NOW });

  it('counts smart blocks that were too easy, and skips at the third', () => {
    let p = emptyProgress(abilityForLevel('N5'));
    const effects = [1, 2, 3].map(() => {
      const { progress, effect } = giveFeedback(p, finished({ type: 'smart' }), 'easy', settings);
      p = progress;
      return effect!;
    });
    expect(effects.map((e) => e.easyStreak)).toEqual([1, 2, 3]);
    expect(effects.map((e) => e.skipped > 0)).toEqual([false, false, true]);
    expect(effects[2].level).toBe('N5');
    expect(p.ability.pace).toBeGreaterThan(1);
  });

  it('only changes the pace for other kinds of blocks', () => {
    const start = { ...emptyProgress({ ...abilityForLevel('N5'), easyStreak: 2 }) };
    for (const mode of [{ type: 'review' }, { type: 'level', level: 'N3' }, { type: 'itemType', itemType: 'trap' }] as const) {
      const { progress, effect } = giveFeedback(start, finished(mode), 'easy', settings);
      expect(effect).toBeUndefined();
      expect(progress.ability).toMatchObject({ easyStreak: 2, skipped: start.ability.skipped });
      expect(progress.ability.pace).toBeGreaterThan(start.ability.pace);
    }
  });
});

describe('withStart (progress saved before the start was)', () => {
  const card = reviewCard(undefined, Rating.Good, NOW);
  const saved = (ids: readonly { id: string }[], ability: Ability): ProgressData => {
    const { start: _start, skipped: _skipped, easyStreak: _streak, ...old } = ability;
    return { ...emptyProgress(old as Ability), cards: Object.fromEntries(ids.map((i) => [i.id, card])) };
  };
  const startOf = (p: ProgressData) => withStart(p).ability.start;
  const of = (type: 'vocab' | 'grammar' | 'kanji', level: Level) => ITEMS_BY_TYPE[type].filter((i) => i.level === level);

  it('goes back to N5 for a learner whose grammar ran ahead into N4', () => {
    const learned = [...of('vocab', 'N5').slice(0, 100), ...of('grammar', 'N5'), ...of('grammar', 'N4').slice(0, 20)];
    expect(startOf(saved(learned, abilityFromTheta(480)))).toBe(of('vocab', 'N5')[0].d);
  });

  it('leaves an N3 learner on N3 after a look at a few N5 words', () => {
    const learned = [...of('vocab', 'N3').slice(0, 80), ...of('vocab', 'N5').slice(0, 5)];
    expect(startOf(saved(learned, abilityForLevel('N3')))).toBe(of('vocab', 'N3')[0].d);
  });

  it('uses the stated level when nothing has been learned, and the kana for a beginner', () => {
    for (const level of ['kana', 'N5', 'N4', 'N2'] as const) {
      expect(startOf(saved([], abilityForLevel(level)))).toBe(abilityForLevel(level).start);
    }
    expect(startOf(saved(ITEMS_BY_TYPE.kana.slice(0, 50), DEFAULT_ABILITY))).toBe(0);
  });

  it('does not send anyone back to the kana who had moved on to words', () => {
    const past = { ...DEFAULT_ABILITY, theta: { ...DEFAULT_ABILITY.theta, kana: 160 } };
    expect(startOf(saved([...ITEMS_BY_TYPE.kana.slice(0, 140), ...of('vocab', 'N5').slice(0, 30)], past))).toBe(of('vocab', 'N5')[0].d);
    expect(startOf(saved(ITEMS_BY_TYPE.kana.slice(0, 140), past))).toBe(150);
  });

  it('has nothing skipped yet', () => {
    expect(withStart(saved([], abilityForLevel('N4'))).ability).toEqual(abilityForLevel('N4'));
  });

  it('keeps a start that is already there', () => {
    const p = emptyProgress({ ...abilityForLevel('N3'), skipped: { vocab: 560, kanji: 0, grammar: 0 }, easyStreak: 2 });
    expect(withStart(p)).toEqual(p);
    const { skipped: _skipped, easyStreak: _streak, ...older } = p.ability;
    expect(withStart({ ...p, ability: older as Ability }).ability).toEqual(abilityForLevel('N3'));
  });
});

describe('streaks and stats', () => {
  const day = (blocks: number): DayStat => ({ blocks, answers: 0, correct: 0, newItems: 0, ms: 0 });

  it('counts consecutive days, including yesterday when today is not done yet', () => {
    const days = {
      [dayKey(NOW - 2 * DAY)]: day(1),
      [dayKey(NOW - DAY)]: day(2),
    };
    expect(currentStreak(days, NOW)).toBe(2);
    expect(currentStreak({ ...days, [dayKey(NOW)]: day(1) }, NOW)).toBe(3);
    expect(currentStreak({ [dayKey(NOW - 3 * DAY)]: day(1) }, NOW)).toBe(0);
  });

  it('finds the best streak', () => {
    const days = {
      '2026-09-01': day(1),
      '2026-09-02': day(1),
      '2026-09-03': day(1),
      '2026-09-10': day(1),
      '2026-09-11': day(0),
    };
    expect(bestStreak(days)).toBe(3);
  });

  it('counts finished blocks per day', () => {
    const p = completeBlock(completeBlock(emptyProgress(), NOW), NOW);
    expect(p.days[dayKey(NOW)].blocks).toBe(2);
  });

  it('tallies progress per level', () => {
    const p = applyAnswer(emptyProgress(abilityForLevel('N5')), check, { choice: 0, correct: true, ms: 1, at: NOW }, false, NOW);
    const progress = levelProgress(p.cards);
    expect(progress.N5.learned).toBe(1);
    expect(progress.N5.byType.vocab.learned).toBe(1);
    const total = Object.values(progress).reduce((sum, row) => sum + row.total, 0);
    expect(total).toBe(ALL_ITEMS.length);
  });
});
