import { getItem, inflectionLessons, ITEMS_BY_TYPE } from '../../content';
import type { GrammarItem, InflectionItem, ItemType, Level } from '../../content/types';
import { abilityForLevel, DEFAULT_ABILITY, floorOf, updateAbility, type Ability, type BlockFeedback } from '../adaptive';
import {
  BLOCK_SIZES,
  buildBlock,
  inKanaStage,
  pickNewItems,
  skipOnFeedback,
  skippedItems,
  studyLevel,
  type BuildInput,
} from '../blockBuilder';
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

/** Cards for the given items, learned and not due for a while. */
function knownCards(items: readonly { id: string }[]): Record<string, CardState> {
  const card = { ...reviewCard(newCard(NOW - DAY), Rating.Easy, NOW - DAY), due: NOW + 30 * DAY };
  return Object.fromEntries(items.map((i) => [i.id, card]));
}

const TYPES: ItemType[] = ['vocab', 'kanji', 'grammar', 'trap', 'inflection'];
const atLevel = (level: Level, types = TYPES) => types.flatMap((t) => ITEMS_BY_TYPE[t].filter((i) => i.level === level));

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
      const picked = pickNewItems(input({ ...base, rng: mulberry32(seed) }), 60, Infinity);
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
    const picked = pickNewItems(input({ ability: abilityForLevel('N1'), focus: { ...only, grammar: false } }), 5, Infinity);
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
      const picked = pickNewItems(input({ mode, focus: only, rng: mulberry32(seed) }), 60, Infinity);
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

  it('teaches one lesson of a form, then practises it', () => {
    const steps = buildBlock(input({ mode: { type: 'form', form: 'verb.te' } }));
    expect(steps).toHaveLength(10);
    expect(steps.filter((s) => s.role === 'intro').map((s) => s.itemId)).toEqual(['i:n5-te-tte']);
    expect(new Set(steps.map((s) => `${s.kind} ${s.variant}`)).size).toBe(10);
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

describe('conjugation in small doses', () => {
  const N5 = abilityForLevel('N5');
  const isLesson = (id: string) => getItem(id)!.type === 'inflection';
  const intros = (steps: ReturnType<typeof buildBlock>) => steps.filter((s) => s.role === 'intro' && isLesson(s.itemId));

  it('explains at most one new form in a block, whatever its length and mode', () => {
    const modes: BuildInput['mode'][] = [
      { type: 'smart' },
      { type: 'level', level: 'N5' },
      { type: 'itemType', itemType: 'inflection' },
      { type: 'form', form: 'verb.te' },
    ];
    // Grammar that needs the て形 everywhere, and no lesson on it yet.
    const cards = knownCards(ITEMS_BY_TYPE.grammar.slice(0, 21));
    for (const mode of modes) {
      for (const size of Object.values(BLOCK_SIZES)) {
        for (let seed = 0; seed < 8; seed++) {
          const steps = buildBlock(input({ mode, size, cards, ability: N5, rng: mulberry32(seed) }));
          expect(steps.length).toBeGreaterThanOrEqual(size - 1);
          expect(intros(steps).length).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('never repeats a word or a sentence while practising one lesson', () => {
    for (const lesson of ITEMS_BY_TYPE.inflection as readonly InflectionItem[]) {
      const known = knownCards(ITEMS_BY_TYPE.inflection.filter((i) => i.d < lesson.d));
      const mode = { type: 'form' as const, form: `${lesson.kind}.${lesson.form}` as const };
      const steps = buildBlock(input({ mode, size: 16, cards: known })).filter((s) => s.itemId === lesson.id && s.role !== 'intro');
      expect(steps.length).toBeGreaterThanOrEqual(3);
      expect(new Set(steps.map((s) => `${s.kind} ${s.variant}`)).size).toBe(steps.length);
    }
  });

  it('teaches a later grammar point instead of one whose form has to wait', () => {
    const cards = knownCards(ITEMS_BY_TYPE.grammar.slice(0, 21));
    const focus = { vocab: false, kanji: false, grammar: true, inflection: true };
    for (let seed = 0; seed < 10; seed++) {
      const picked = pickNewItems(input({ cards, focus, ability: N5, rng: mulberry32(seed) }), 6);
      const grammar = picked.filter((i): i is GrammarItem => i.type === 'grammar');
      expect(picked).toHaveLength(6);
      expect(grammar.length).toBeGreaterThanOrEqual(5);
      for (const g of grammar) {
        for (const lesson of (g.forms ?? []).flatMap(inflectionLessons)) {
          expect(cards[lesson.id] ?? picked.some((i) => i.id === lesson.id)).toBeTruthy();
        }
      }
    }
  });

  it('waits with the next lesson until the last one has been answered right again', () => {
    const [first] = ITEMS_BY_TYPE.inflection;
    const learning = reviewCard(newCard(NOW - DAY), Rating.Good, NOW - DAY);
    const settled = reviewCard(learning, Rating.Good, NOW - DAY + 700_000);
    const lessonsIn = (card: CardState) =>
      Array.from({ length: 40 }, (_, seed) =>
        intros(buildBlock(input({ ability: N5, size: 16, cards: { [first.id]: card }, rng: mulberry32(seed) }))),
      ).flat().length;
    expect(lessonsIn(learning)).toBe(0);
    expect(lessonsIn({ ...settled, due: NOW + 3 * DAY })).toBeGreaterThan(5);
  });

  it('asks a lesson that has not stuck yet before a long queue of words', () => {
    const [first] = ITEMS_BY_TYPE.inflection;
    const cards = {
      ...dueCards(ITEMS_BY_TYPE.vocab.slice(0, 60).map((i) => i.id)),
      [first.id]: reviewCard(newCard(NOW - DAY), Rating.Again, NOW - DAY),
    };
    const steps = buildBlock(input({ ability: N5, cards }));
    expect(steps.some((s) => s.itemId === first.id && s.role === 'review')).toBe(true);
  });

  it('keeps conjugation to a fifth of a mixed block and leaves the rest due', () => {
    const cards = {
      ...dueCards(ITEMS_BY_TYPE.inflection.slice(0, 12).map((i) => i.id)),
      ...dueCards(ITEMS_BY_TYPE.vocab.slice(0, 30).map((i) => i.id)),
    };
    for (const [size, most] of [[5, 1], [10, 2], [16, 3]]) {
      const steps = buildBlock(input({ ability: N5, size, cards }));
      expect(steps.filter((s) => s.role === 'review' && isLesson(s.itemId))).toHaveLength(most);
      expect(steps).toHaveLength(size);
    }
  });

  it('still reviews all of it when nothing else is due', () => {
    const cards = dueCards(ITEMS_BY_TYPE.inflection.slice(0, 12).map((i) => i.id));
    const steps = buildBlock(input({ mode: { type: 'review' }, cards }));
    expect(steps).toHaveLength(10);
    expect(new Set(steps.map((s) => s.itemId)).size).toBe(10);
  });
});

describe('one level after the other', () => {
  const N5 = abilityForLevel('N5');
  const levelsOf = (over: Partial<BuildInput>) =>
    new Set(Array.from({ length: 20 }, (_, seed) => pickNewItems(input({ ...over, rng: mulberry32(seed) }), 8)).flat().map((i) => i.level));

  it.each(TYPES)('stays on N5 while only some %s of it is left, however good the learner is', (type) => {
    const left = atLevel('N5', [type]).slice(-3);
    const cards = knownCards(atLevel('N5').filter((i) => !left.includes(i)));
    const ability = { ...N5, theta: { ...N5.theta, vocab: 700, kanji: 700, grammar: 700 } };
    expect(studyLevel(input({ cards, ability }))).toBe('N5');
    expect([...levelsOf({ cards, ability })]).toEqual(['N5']);
  });

  it('opens N4, all kinds of it, once everything in N5 has been introduced', () => {
    const cards = knownCards(atLevel('N5'));
    expect(studyLevel(input({ cards, ability: N5 }))).toBe('N4');
    const picked = pickNewItems(input({ cards, ability: N5 }), 80);
    expect(new Set(picked.map((i) => i.level))).toEqual(new Set(['N4']));
    expect(new Set(picked.map((i) => i.type))).toEqual(new Set(TYPES));
  });

  it('brings a learner back to N5 whose grammar had run ahead', () => {
    const cards = knownCards([...atLevel('N5', ['grammar', 'kanji', 'inflection', 'trap']), ...atLevel('N4', ['grammar']).slice(0, 20)]);
    const picked = pickNewItems(input({ cards, ability: N5 }), 10);
    expect(picked.every((i) => i.level === 'N5' && i.type === 'vocab')).toBe(true);
  });

  it('does not wait for what the learner has switched off', () => {
    const focus = { vocab: true, kanji: true, grammar: true, inflection: false };
    const cards = knownCards(atLevel('N5', ['vocab', 'kanji', 'grammar', 'trap']));
    expect(studyLevel(input({ cards, ability: N5, focus }))).toBe('N4');
    expect(studyLevel(input({ cards, ability: N5 }))).toBe('N5');
  });

  it('spreads grammar and conjugation over the whole level', () => {
    // Learn N5 in the order the app teaches it, and stop when 80% is done: some of everything is left.
    const total = atLevel('N5').length;
    const rng = mulberry32(4);
    const cards: Record<string, CardState> = {};
    while (Object.keys(cards).length < total * 0.8) Object.assign(cards, knownCards(pickNewItems(input({ ability: N5, cards, rng }), 10)));
    for (const type of ['vocab', 'kanji', 'grammar'] as const) {
      const all = atLevel('N5', [type]);
      const done = all.filter((i) => cards[i.id]).length / all.length;
      expect(done).toBeGreaterThan(0.6);
      expect(done).toBeLessThan(1);
    }
  });

  it('goes from easy to hard, whatever the answers say', () => {
    const ability = { ...N5, theta: { ...N5.theta, vocab: 700 } };
    const focus = { vocab: true, kanji: false, grammar: false, inflection: false };
    const words = pickNewItems(input({ ability, focus }), 60).filter((i) => i.type === 'vocab');
    expect(words).toEqual(ITEMS_BY_TYPE.vocab.slice(0, words.length));
  });

  it('finishes the kana before N5, and does not ask them of anyone who started later', () => {
    const cards = knownCards(ITEMS_BY_TYPE.kana.slice(0, -1));
    const ability = { ...DEFAULT_ABILITY, theta: { ...DEFAULT_ABILITY.theta, kana: 300 } };
    expect(studyLevel(input({ cards, ability }))).toBe('kana');
    expect(studyLevel(input({ cards: knownCards(ITEMS_BY_TYPE.kana), ability }))).toBe('N5');
    expect(inKanaStage(input({ ability: N5 }))).toBe(false);
  });

  it('starts at the stated level, or at the chosen one in manual mode', () => {
    for (const level of ['kana', 'N5', 'N4', 'N3', 'N2', 'N1'] as const) {
      expect(studyLevel(input({ ability: abilityForLevel(level) }))).toBe(level);
      expect(studyLevel(input({ difficultyMode: 'manual', manualLevel: level }))).toBe(level);
    }
    const manual = { difficultyMode: 'manual' as const, manualLevel: 'N5' as const };
    expect([...levelsOf({ ...manual, cards: knownCards(atLevel('N5', ['grammar', 'kanji'])) })]).toEqual(['N5']);
    expect(studyLevel(input({ ...manual, cards: knownCards(atLevel('N5')) }))).toBe('N4');
  });

  it('stays on the last level when there is nothing left at all', () => {
    const cards = knownCards(TYPES.flatMap((t) => ITEMS_BY_TYPE[t]));
    expect(studyLevel(input({ cards, ability: N5 }))).toBe('N1');
    expect(pickNewItems(input({ cards, ability: N5 }), 5)).toEqual([]);
    expect(buildBlock(input({ cards, ability: N5 }))).toHaveLength(10);
  });
});

describe('skipping what is too easy', () => {
  const N5 = abilityForLevel('N5');
  const words = atLevel('N5', ['vocab']);
  const next = (over: Partial<BuildInput>) => pickNewItems(input({ focus: { vocab: true, kanji: false, grammar: false, inflection: false }, ...over }), 12);
  /** Gives the same feedback for several blocks, each of which introduced a word. */
  const say = (feedback: BlockFeedback, times: number, ability: Ability, over: Partial<BuildInput> = {}, item = words[0]) => {
    let skipped = 0;
    for (let i = 0; i < times; i++) {
      const effect = skipOnFeedback(input({ ...over, ability }), [item], feedback)!;
      ability = effect.ability;
      skipped = effect.skipped;
    }
    return { ability, skipped };
  };

  it('skips nothing for one or two blocks that were too easy', () => {
    const { ability, skipped } = say('easy', 2, N5);
    expect(skipped).toBe(0);
    expect(ability.easyStreak).toBe(2);
    expect(skippedItems(input({ ability }))).toEqual([]);
    expect(next({ ability })[0].d).toBe(words[0].d);
  });

  it('skips a part of the level at the third in a row, and more at the fourth', () => {
    const cards = knownCards(words.slice(0, 100));
    const third = say('easy', 3, N5, { cards });
    expect(third.skipped).toBeGreaterThan(50);
    expect(third.skipped).toBeLessThan(120);
    expect(skippedItems(input({ cards, ability: third.ability }))).toHaveLength(third.skipped);
    const first = next({ cards, ability: third.ability })[0];
    expect(first.d).toBeGreaterThanOrEqual(words[100].d + 30);
    expect(first.level).toBe('N5');
    const fourth = say('easy', 1, third.ability, { cards });
    expect(fourth.skipped).toBeGreaterThan(50);
    expect(next({ cards, ability: fourth.ability })[0].d).toBeGreaterThan(first.d);
  });

  it('skips a small part each time, wherever the learner is in each kind of content', () => {
    const traps = atLevel('N5', ['trap']);
    for (const seenWords of [0, 100, 300, 500]) {
      for (const seenTraps of [0, 11, 14]) {
        const cards = knownCards([...words.slice(0, seenWords), ...traps.slice(0, seenTraps), ...atLevel('N5', ['grammar'])]);
        let { ability } = say('easy', 2, N5, { cards });
        for (const item of [words[0], atLevel('N5', ['kanji'])[0], atLevel('N5', ['grammar'])[0]]) {
          const effect = say('easy', 1, ability, { cards }, item);
          ability = { ...effect.ability, easyStreak: 2 };
          expect(effect.skipped).toBeLessThanOrEqual(150);
        }
      }
    }
  });

  it('starts counting again after 剛剛好 or 太難', () => {
    for (const other of ['ok', 'hard'] as const) {
      const ability = say('easy', 2, say(other, 1, say('easy', 2, N5).ability).ability).ability;
      expect(ability.easyStreak).toBe(2);
      expect(skippedItems(input({ ability }))).toEqual([]);
    }
  });

  it('brings the skipped part back when it gets too hard', () => {
    const { ability, skipped } = say('easy', 3, N5);
    const back = say('hard', 1, ability);
    expect(back.skipped).toBe(-skipped);
    expect(next({ ability: back.ability })[0].d).toBe(words[0].d);
    expect(say('ok', 1, ability).skipped).toBe(0);
  });

  it('brings it back as well when the answers go wrong', () => {
    let { ability } = say('easy', 4, N5);
    const before = floorOf(ability, 'vocab');
    for (let i = 0; i < 40; i++) ability = updateAbility(ability, 'vocab', before + 5, 0);
    expect(floorOf(ability, 'vocab')).toBeLessThan(before);
  });

  it('skips only the kinds of content the blocks introduced, and never conjugation', () => {
    const { ability } = say('easy', 3, N5);
    expect(new Set(skippedItems(input({ ability })).map((i) => i.type))).toEqual(new Set(['vocab', 'trap']));
    const lessonOnly = skipOnFeedback(input({ ability: N5 }), [ITEMS_BY_TYPE.inflection[0]], 'easy');
    expect(lessonOnly).toBeNull();
    const verbs = pickNewItems(input({ ability, focus: { vocab: false, kanji: false, grammar: false, inflection: true } }), 1);
    expect(verbs[0].id).toBe(ITEMS_BY_TYPE.inflection[0].id);
  });

  it('opens N4 when all of N5 has been skipped, without cutting into N4', () => {
    let ability = N5;
    let blocks = 0;
    while (studyLevel(input({ ability })) === 'N5' && blocks < 20) {
      const effect = skipOnFeedback(input({ ability }), atLevel('N5', ['vocab', 'kanji', 'grammar']), 'easy')!;
      ability = effect.ability;
      blocks += 1;
      expect(effect).toMatchObject({ level: 'N5', easyStreak: blocks, next: studyLevel(input({ ability })) });
    }
    // N4 has to be found too easy three times of its own.
    expect(ability.easyStreak).toBe(0);
    expect(blocks).toBeGreaterThanOrEqual(8);
    expect(blocks).toBeLessThan(12);
    expect(studyLevel(input({ ability }))).toBe('N4');
    const unseen = pickNewItems(input({ ability }), 60, 0);
    for (const type of ['vocab', 'kanji', 'grammar'] as const) {
      const firsts = atLevel('N4', [type]).filter((i) => i.type !== 'grammar' || !('forms' in i && i.forms?.length));
      expect(unseen.some((i) => i.id === firsts[0].id)).toBe(true);
    }
  });

  it('takes the conjugation left over along to N4, but only when part of N5 was skipped', () => {
    const { ability } = say('easy', 3, N5, { cards: knownCards(words.slice(0, 300)) });
    const skipped = skippedItems(input({ ability, cards: knownCards(words.slice(0, 300)) }));
    const cards = knownCards(atLevel('N5', ['vocab', 'kanji', 'grammar', 'trap']).filter((i) => !skipped.includes(i)));
    expect(studyLevel(input({ ability, cards }))).toBe('N4');
    const lessons = pickNewItems(input({ ability, cards, focus: { vocab: false, kanji: false, grammar: false, inflection: true } }), 1);
    expect(lessons[0].id).toBe(ITEMS_BY_TYPE.inflection[0].id);
    const all = knownCards(atLevel('N5', ['vocab', 'kanji', 'grammar', 'trap']));
    expect(studyLevel(input({ ability: N5, cards: all }))).toBe('N5');
  });

  it('does not count the block that finished a level: the next one is harder already', () => {
    const cards = knownCards(atLevel('N5'));
    const { ability, skipped } = say('easy', 1, { ...N5, easyStreak: 2 }, { cards }, words[words.length - 1]);
    expect(ability.easyStreak).toBe(0);
    expect(skipped).toBe(0);
  });

  it('takes no notice of reviews, kana and manual mode', () => {
    expect(skipOnFeedback(input({ ability: N5 }), [], 'easy')).toBeNull();
    expect(skipOnFeedback(input(), [words[0]], 'easy')).toBeNull();
    expect(skipOnFeedback(input({ ability: N5, difficultyMode: 'manual' }), [words[0]], 'easy')).toBeNull();
  });

  it('keeps skipped items in a block of that level', () => {
    const { ability } = say('easy', 3, N5);
    const picked = next({ ability, mode: { type: 'level', level: 'N5' } });
    expect(picked.some((i) => i.id === words[0].id)).toBe(true);
  });
});
