import { getItem, inflectionLessons, ITEMS_BY_TYPE } from '../../content';
import type { GrammarItem, InflectionItem } from '../../content/types';
import { abilityForLevel, DEFAULT_ABILITY } from '../adaptive';
import { buildBlock, pickNewItems, type BuildInput } from '../blockBuilder';
import { LISTENING_KINDS } from '../exercises';
import { mulberry32 } from '../random';
import { newCard, Rating, reviewCard, type CardState } from '../srs';

const NOW = new Date(2026, 8, 24, 8, 0).getTime();
const DAY = 86_400_000;

function input(overrides: Partial<BuildInput> = {}): BuildInput {
  return {
    mode: { type: 'smart' },
    size: 10,
    now: NOW,
    cards: {},
    ability: DEFAULT_ABILITY,
    sound: true,
    difficultyMode: 'auto',
    manualLevel: 'N5',
    focus: { vocab: true, kanji: true, grammar: true, inflection: true },
    rng: mulberry32(1),
    ...overrides,
  };
}

/** Cards for the given items, reviewed a week ago so they are due now. */
function dueCards(ids: string[]): Record<string, CardState> {
  const cards: Record<string, CardState> = {};
  for (const id of ids) cards[id] = { ...reviewCard(newCard(NOW - 7 * DAY), Rating.Good, NOW - 7 * DAY), due: NOW - DAY };
  return cards;
}

describe('buildBlock', () => {
  it('starts a complete beginner with hiragana, easiest first', () => {
    const steps = buildBlock(input());
    expect(steps).toHaveLength(10);
    const items = steps.map((s) => getItem(s.itemId)!);
    expect(items.every((i) => i.type === 'kana')).toBe(true);
    expect(steps[0]).toMatchObject({ role: 'intro', itemId: 'ka:あ' });
  });

  it('checks every new item after introducing it', () => {
    const steps = buildBlock(input({ ability: abilityForLevel('N5') }));
    steps.forEach((step, i) => {
      if (step.role !== 'check') return;
      const introIndex = steps.findIndex((s) => s.role === 'intro' && s.itemId === step.itemId);
      expect(introIndex).toBeGreaterThanOrEqual(0);
      expect(introIndex).toBeLessThan(i);
    });
  });

  it('gives an N5 learner N5 vocabulary, kanji or grammar instead of kana', () => {
    const steps = buildBlock(input({ ability: abilityForLevel('N5'), size: 16 }));
    const items = steps.map((s) => getItem(s.itemId)!);
    expect(items.some((i) => i.type === 'kana')).toBe(false);
    expect(items.every((i) => i.level === 'N5')).toBe(true);
  });

  it('skips material below the learner’s level', () => {
    // Inflection is the exception: its lessons build on each other from N5 up.
    const focus = { vocab: true, kanji: true, grammar: true, inflection: false };
    const steps = buildBlock(input({ ability: abilityForLevel('N4'), focus }));
    const firstNew = getItem(steps.find((s) => s.role === 'intro')!.itemId)!;
    expect(firstNew.d).toBeGreaterThanOrEqual(abilityForLevel('N4').theta.vocab - 120);
  });

  it('never uses listening exercises in silent mode', () => {
    for (let seed = 0; seed < 10; seed++) {
      const due = dueCards(ITEMS_BY_TYPE.vocab.slice(0, 12).map((i) => i.id));
      const steps = buildBlock(input({ sound: false, cards: due, rng: mulberry32(seed), ability: abilityForLevel('N5') }));
      expect(steps.some((s) => LISTENING_KINDS.has(s.kind))).toBe(false);
    }
  });

  it('puts due reviews into the block, oldest first', () => {
    const ids = ITEMS_BY_TYPE.vocab.slice(0, 20).map((i) => i.id);
    const cards = dueCards(ids);
    cards[ids[5]] = { ...cards[ids[5]], due: NOW - 5 * DAY };
    const steps = buildBlock(input({ mode: { type: 'review' }, cards }));
    expect(steps).toHaveLength(10);
    expect(steps.every((s) => s.role === 'review')).toBe(true);
    expect(steps[0].itemId).toBe(ids[5]);
  });

  it('returns nothing to review for a brand-new learner', () => {
    expect(buildBlock(input({ mode: { type: 'review' } }))).toEqual([]);
  });

  it('keeps manual mode on the chosen level', () => {
    const steps = buildBlock(input({ difficultyMode: 'manual', manualLevel: 'N5', ability: abilityForLevel('N1') }));
    for (const step of steps) expect(getItem(step.itemId)!.level).toBe('N5');
  });

  it('builds a false-friend block from the trap module', () => {
    const steps = buildBlock(input({ mode: { type: 'itemType', itemType: 'trap' }, size: 5 }));
    expect(steps.length).toBeGreaterThan(0);
    for (const step of steps) expect(getItem(step.itemId)!.type).toBe('trap');
  });

  it('is deterministic for a given seed', () => {
    const a = buildBlock(input({ ability: abilityForLevel('N5'), rng: mulberry32(9) }));
    const b = buildBlock(input({ ability: abilityForLevel('N5'), rng: mulberry32(9) }));
    expect(a).toEqual(b);
  });

  it('favours reviews when there is a large backlog', () => {
    const ids = ITEMS_BY_TYPE.vocab.slice(0, 60).map((i) => i.id);
    const steps = buildBlock(input({ ability: abilityForLevel('N5'), cards: dueCards(ids) }));
    expect(steps.filter((s) => s.role === 'intro').length).toBeLessThanOrEqual(1);
  });
});

describe('verb and adjective inflection', () => {
  const only = { vocab: false, kanji: false, grammar: true, inflection: true };
  const learned = (items: readonly { id: string }[]) => dueCards(items.map((i) => i.id));

  it('teaches the forms a grammar point is built on before the grammar point', () => {
    // Everything up to 〜てください is learned; the four て形 lessons are not.
    const grammar = ITEMS_BY_TYPE.grammar as readonly GrammarItem[];
    const at = grammar.findIndex((g) => g.id === 'g:n5-te-kudasai');
    const cards = learned(grammar.slice(0, at));
    const base = { ability: abilityForLevel('N5'), cards, focus: { ...only, inflection: true } };
    const lessons = inflectionLessons('verb.te');
    expect(lessons).toHaveLength(4);
    for (let seed = 0; seed < 5; seed++) {
      const picked = pickNewItems(input({ ...base, rng: mulberry32(seed) }), 40);
      const position = (id: string) => picked.findIndex((i) => i.id === id);
      expect(position('g:n5-te-kudasai')).toBeGreaterThan(-1);
      for (const lesson of lessons) {
        expect(position(lesson.id)).toBeGreaterThan(-1);
        expect(position(lesson.id)).toBeLessThan(position('g:n5-te-kudasai'));
      }
      expect(new Set(picked.map((i) => i.id)).size).toBe(picked.length);
    }
  });

  it('starts from the first lesson at any level, in order', () => {
    const picked = pickNewItems(input({ ability: abilityForLevel('N1'), focus: { ...only, grammar: false } }), 5);
    expect(picked.map((i) => i.id)).toEqual(ITEMS_BY_TYPE.inflection.slice(0, 5).map((i) => i.id));
  });

  it('stays out of the way when switched off', () => {
    const off = { vocab: true, kanji: true, grammar: true, inflection: false };
    const picked = pickNewItems(input({ ability: abilityForLevel('N4'), focus: off }), 60);
    expect(picked.some((i) => i.type === 'inflection')).toBe(false);
  });

  it('puts the forms first in a level block too, without leaving the level', () => {
    const mode = { type: 'level' as const, level: 'N4' as const };
    for (let seed = 0; seed < 5; seed++) {
      const picked = pickNewItems(input({ mode, focus: only, rng: mulberry32(seed) }), 20);
      const position = (id: string) => picked.findIndex((i) => i.id === id);
      expect(picked.every((i) => i.level === 'N4')).toBe(true);
      expect(position('g:n4-potential')).toBeGreaterThan(-1);
      for (const lesson of inflectionLessons('verb.potential')) {
        expect(position(lesson.id)).toBeGreaterThan(-1);
        expect(position(lesson.id)).toBeLessThan(position('g:n4-potential'));
      }
    }
  });

  it('stays on the chosen level in manual mode', () => {
    const manual = { difficultyMode: 'manual' as const, manualLevel: 'N3' as const, focus: only };
    for (const item of pickNewItems(input({ ...manual, ability: abilityForLevel('N3') }), 12)) expect(item.level).toBe('N3');
  });

  it('fills a practice block on one form with different words', () => {
    const lessons = inflectionLessons('verb.te');
    const steps = buildBlock(input({ mode: { type: 'form', form: 'verb.te' }, size: 16, cards: learned(lessons) }));
    expect(steps).toHaveLength(16);
    for (const step of steps) expect(getItem(step.itemId)).toMatchObject({ type: 'inflection', kind: 'verb', form: 'te' });
    expect(steps.filter((s) => s.role === 'review')).toHaveLength(4);
    expect(steps.filter((s) => s.role === 'drill')).toHaveLength(12);
    expect(new Set(steps.map((s) => s.id)).size).toBe(16);
    expect(new Set(steps.map((s) => `${s.itemId} ${s.kind} ${s.variant}`)).size).toBe(16);
  });

  it('teaches the lessons of a form before practising them', () => {
    const steps = buildBlock(input({ mode: { type: 'form', form: 'adj.nai' } }));
    expect(steps).toHaveLength(10);
    expect(steps.filter((s) => s.role === 'intro')).toHaveLength(2);
    steps.forEach((step, i) => {
      if (step.role === 'intro') return;
      expect(steps.slice(0, i).some((s) => s.role === 'intro' && s.itemId === step.itemId)).toBe(true);
    });
  });

  it('keeps adjectives and verbs apart', () => {
    expect(inflectionLessons('adj.te').every((i: InflectionItem) => i.kind === 'adj')).toBe(true);
    expect(inflectionLessons('verb.nai').every((i: InflectionItem) => i.kind === 'verb')).toBe(true);
  });
});
