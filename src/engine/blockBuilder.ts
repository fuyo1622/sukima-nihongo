import { getItem, inflectionLessons, ITEMS_BY_TYPE, KANA_ITEMS, skillOf } from '../content';
import { LEVELS, type FormRef, type Item, type ItemType, type Level } from '../content/types';
import { floorOf, KANA_DONE, type Ability, type BlockFeedback, type LevelSkill } from './adaptive';
import { checkKind, makeStep, reviewKind, type Step } from './exercises';
import { LEVEL_BANDS, levelForTheta } from './levels';
import { pickWeighted, shuffle, type Rng } from './random';
import { isDue, retrievability, State, type CardState } from './srs';

export type BlockMode =
  /** 智慧學習: due reviews plus new items picked by the adaptive engine. */
  | { type: 'smart' }
  /** 只複習: due items first, then the weakest learned items. */
  | { type: 'review' }
  /** New items and reviews from one level (chosen on the course screen). */
  | { type: 'level'; level: Level }
  /** One kind of content, e.g. the 漢字陷阱 (false friends) module. */
  | { type: 'itemType'; itemType: ItemType }
  /** Practice on one verb or adjective form, e.g. the て形 of verbs. */
  | { type: 'form'; form: FormRef };

export interface Focus {
  vocab: boolean;
  kanji: boolean;
  grammar: boolean;
  /** 動詞・形容詞變化 */
  inflection: boolean;
}

export interface BuildInput {
  mode: BlockMode;
  /** Target number of steps (an intro and its check count as two). */
  size: number;
  now: number;
  cards: Readonly<Record<string, CardState>>;
  ability: Ability;
  sound: boolean;
  difficultyMode: 'auto' | 'manual';
  manualLevel: Level;
  focus: Focus;
  rng: Rng;
}

/** Block length options, in steps. Roughly 10–20 seconds per step. */
export const BLOCK_SIZES = { 1: 5, 3: 10, 5: 16 } as const;

/** Everything that decides which level a learner is on. */
export type Study = Pick<BuildInput, 'cards' | 'ability' | 'difficultyMode' | 'manualLevel' | 'focus'>;

export function inKanaStage(study: Study): boolean {
  const fromKana = study.difficultyMode === 'manual' ? study.manualLevel === 'kana' : study.ability.start < KANA_DONE;
  return fromKana && KANA_ITEMS.some((k) => !study.cards[k.id]);
}

/** The kinds of content the learner wants, besides kana. */
function studyTypes({ focus }: Study): ItemType[] {
  const types: ItemType[] = [];
  if (focus.vocab) types.push('vocab', 'trap');
  if (focus.kanji) types.push('kanji');
  if (focus.grammar) types.push('grammar');
  if (focus.inflection) types.push('inflection');
  return types.length > 0 ? types : ['vocab'];
}

const rank = (level: Level) => LEVELS.indexOf(level);

function levelSkillOf(item: Item): LevelSkill | undefined {
  const skill = skillOf(item.type);
  return skill === 'kana' ? undefined : skill;
}

/** What a smart block can still teach of one type while the learner is on `level`. */
function leftAt(level: Level, type: ItemType, study: Study): Item[] {
  const manual = study.difficultyMode === 'manual';
  return ITEMS_BY_TYPE[type].filter((item) => {
    if (study.cards[item.id]) return false;
    // Later forms build on earlier ones, so lessons from lower levels aren't skipped for a higher start;
    // whoever knows one says 我已經會了 and it is gone in two taps.
    if (type === 'inflection' && !manual) return rank(item.level) <= rank(level);
    const skill = levelSkillOf(item);
    return item.level === level && (manual || !skill || item.d >= floorOf(study.ability, skill));
  });
}

/**
 * The level the learner is on: the first one, from where they started, with anything left to learn. New
 * items come from this level only, so the next level opens when all of this one has been introduced or
 * skipped. Conjugation can't be skipped: if a learner has skipped part of a level and only its lessons are left,
 * they go along to the next level instead of holding it up.
 */
export function studyLevel(study: Study): Level {
  if (inKanaStage(study)) return 'kana';
  const from = study.difficultyMode === 'manual' ? study.manualLevel : levelForTheta(study.ability.start);
  const types = studyTypes(study);
  const levels = LEVELS.slice(Math.max(rank(from), rank('N5')));
  const skippedLevels = new Set(skippedItems(study).map((item) => item.level));
  const holds = (level: Level) => (type: ItemType) =>
    !(type === 'inflection' && skippedLevels.has(level)) && leftAt(level, type, study).length > 0;
  return levels.find((level) => types.some(holds(level))) ?? levels[levels.length - 1];
}

/** Items skipped because the blocks were too easy. 課程 → 學 N5 still teaches them. */
export function skippedItems(study: Study): Item[] {
  if (study.difficultyMode === 'manual') return [];
  return studyTypes(study).flatMap((type) =>
    ITEMS_BY_TYPE[type].filter((item) => {
      const skill = levelSkillOf(item);
      return !!skill && !study.cards[item.id] && item.d >= study.ability.start && item.d < study.ability.skipped[skill];
    }),
  );
}

/** Blocks in a row the learner has to find too easy before anything is skipped. */
export const EASY_BLOCKS_TO_SKIP = 3;
/** How much is skipped at a time, in item difficulty: about a seventh of N5, a fifth of the other levels. */
const SKIP_STEP = 30;

export interface FeedbackEffect {
  ability: Ability;
  /** Items skipped by this feedback; negative when skipped ones come back. */
  skipped: number;
  /** The level they were skipped from, and the one the learner is on now. */
  level: Level;
  next: Level;
  /** Blocks in a row found too easy, this one included. */
  easyStreak: number;
}

/**
 * Skips ahead when the learner says for the third block in a row, and for every one after that, that it was too
 * easy; 太難 brings the last skipped part back. Only the kinds of content the block introduced are affected, and
 * never conjugation, which builds up step by step. `null` for blocks that say nothing about the level's
 * difficulty: reviews, practice and kana. Every level counts anew.
 */
export function skipOnFeedback(study: Study, introduced: readonly Item[], feedback: BlockFeedback): FeedbackEffect | null {
  const { ability } = study;
  const skills = [...new Set(introduced.flatMap((item) => levelSkillOf(item) ?? []))];
  if (study.difficultyMode === 'manual' || skills.length === 0 || inKanaStage(study)) return null;

  const level = studyLevel(study);
  const skipped = { ...ability.skipped };
  let easyStreak = 0;
  if (feedback === 'hard') {
    for (const skill of skills) skipped[skill] = Math.max(0, skipped[skill] - SKIP_STEP);
  } else if (feedback === 'easy' && introduced.some((item) => item.level === level)) {
    // (Otherwise the block finished a level: the next one is harder already.)
    easyStreak = ability.easyStreak + 1;
    if (easyStreak >= EASY_BLOCKS_TO_SKIP) {
      for (const skill of skills) {
        // Count from the learner's place in the words themselves: the few false friends, which share their skill,
        // may be far ahead of them or behind.
        const next = leftAt(level, skill, study)[0];
        skipped[skill] = Math.max(skipped[skill], Math.min(next ? next.d + SKIP_STEP : Infinity, LEVEL_BANDS[level][1]));
      }
    }
  }
  const after = { ...study, ability: { ...ability, skipped, easyStreak } };
  const next = studyLevel(after);
  return {
    ability: next === level ? after.ability : { ...after.ability, easyStreak: 0 },
    skipped: skippedItems(after).length - skippedItems(study).length,
    level,
    next,
    easyStreak,
  };
}

function matchesMode(item: Item, mode: BlockMode): boolean {
  if (mode.type === 'level') return item.level === mode.level;
  if (mode.type === 'itemType') return item.type === mode.itemType;
  if (mode.type === 'form') return item.type === 'inflection' && `${item.kind}.${item.form}` === mode.form;
  return true;
}

/** Due items, most overdue first. */
export function dueItems(
  cards: Readonly<Record<string, CardState>>,
  now: number,
  filter: (item: Item) => boolean = () => true,
): Item[] {
  return Object.entries(cards)
    .filter(([, card]) => isDue(card, now))
    .sort(([, a], [, b]) => a.due - b.due)
    .flatMap(([id]) => {
      const item = getItem(id);
      return item && filter(item) ? [item] : [];
    });
}

/** Learned items that are not due yet, least likely to be remembered first. */
function weakestLearned(
  cards: Readonly<Record<string, CardState>>,
  now: number,
  filter: (item: Item) => boolean,
  exclude: ReadonlySet<string>,
): Item[] {
  return Object.entries(cards)
    .filter(([id, card]) => card.state !== State.New && !exclude.has(id))
    .map(([id, card]) => ({ item: getItem(id), r: retrievability(card, now) }))
    .filter((x): x is { item: Item; r: number } => !!x.item && filter(x.item))
    .sort((a, b) => a.r - b.r)
    .map((x) => x.item);
}

function newItemTarget(input: BuildInput, dueCount: number): number {
  const { size, mode, ability } = input;
  if (mode.type === 'review') return 0;
  const base = size >= 16 ? 4 : size >= 10 ? 3 : 1;
  let n = Math.round(base * ability.pace);
  // A big review backlog means the learner is overloaded: consolidate before adding more.
  if (mode.type === 'smart' && dueCount > size * 3) n = Math.min(n, 1);
  return Math.min(Math.max(n, mode.type === 'smart' ? 0 : 1), Math.floor(size / 2));
}

/**
 * How much faster than vocabulary each type is used up. New items are shared out by how much of the level is
 * left of each type, so they all last until its end: grammar comes sooner, but doesn't run out weeks early.
 */
const LEAD: Record<ItemType, number> = { kana: 1, vocab: 1, trap: 1, kanji: 1.3, grammar: 2, inflection: 2.5 };

/** Unseen items the block may introduce, per type in teaching order, and how often to draw from each. */
function newItemPools(input: BuildInput): { pools: Map<ItemType, Item[]>; weights: Partial<Record<ItemType, number>> } {
  const { mode, cards } = input;
  const pools = new Map<ItemType, Item[]>();
  const unseen = (type: ItemType) => ITEMS_BY_TYPE[type].filter((item) => !cards[item.id] && matchesMode(item, mode));

  if (mode.type === 'itemType' || mode.type === 'form') {
    const type = mode.type === 'form' ? 'inflection' : mode.itemType;
    return { pools: pools.set(type, unseen(type)), weights: { [type]: 1 } };
  }
  if (mode.type === 'level' && mode.level === 'kana') return { pools: pools.set('kana', unseen('kana')), weights: { kana: 1 } };

  const level = mode.type === 'level' ? mode.level : studyLevel(input);
  if (level === 'kana') {
    const kana = unseen('kana');
    pools.set('kana', kana);
    if (kana.some((k) => k.type === 'kana' && k.script === 'hiragana' && k.group === 'basic')) return { pools, weights: { kana: 1 } };
    // Once the basic hiragana are in, mix in easy words so the kana get used right away.
    pools.set('vocab', leftAt('N5', 'vocab', input));
    return { pools, weights: { kana: 0.6, vocab: 0.4 } };
  }

  const weights: Partial<Record<ItemType, number>> = {};
  for (const type of studyTypes(input)) {
    const pool = mode.type === 'level' ? unseen(type) : leftAt(level, type, input);
    pools.set(type, pool);
    weights[type] = pool.length * LEAD[type];
  }
  return { pools, weights };
}

/** Conjugation is hard to take in, so a block explains at most one new form, whatever its length. */
const LESSONS_PER_BLOCK = 1;

const isInflection = (item: Item) => item.type === 'inflection';

/** Conjugation questions a mixed block may ask: one step in five. A 變化 practice block has no limit. */
function inflectionRoom({ mode, size }: BuildInput): number {
  return mode.type === 'itemType' || mode.type === 'form' ? Infinity : Math.max(1, Math.round(size / 5));
}

/** A conjugation lesson still being learned. It has to be answered right again before the next one comes. */
function isPending(item: Item, cards: Readonly<Record<string, CardState>>): boolean {
  return isInflection(item) && !!cards[item.id] && cards[item.id].state !== State.Review;
}

/**
 * The first unseen lesson on a form this item is built on, if any: 〜てください makes no sense to someone
 * who can't make the て形 yet, and a wrong answer there would say nothing about the grammar.
 */
function missingForm(item: Item, seen: (id: string) => boolean, sameLevel: boolean): Item | undefined {
  if (item.type !== 'grammar') return undefined;
  return (item.forms ?? [])
    .flatMap(inflectionLessons)
    .filter((lesson) => !seen(lesson.id))
    .filter((l) => (sameLevel ? l.level === item.level : LEVELS.indexOf(l.level) <= LEVELS.indexOf(item.level)))
    .sort((a, b) => a.d - b.d)[0];
}

/** Picks up to `count` new items, at most `lessons` of them on conjugation. */
export function pickNewItems(input: BuildInput, count: number, lessons = LESSONS_PER_BLOCK): Item[] {
  const { pools, weights } = newItemPools(input);
  const { mode } = input;
  const formsFirst = (mode.type === 'smart' || mode.type === 'level') && input.focus.inflection;
  // A learner who chose a level gets nothing from the levels below it.
  const sameLevel = mode.type === 'level' || input.difficultyMode === 'manual';
  const picked: Item[] = [];
  const seen = (id: string) => !!input.cards[id] || picked.some((item) => item.id === id);
  while (picked.length < count) {
    const type = pickWeighted(weights, input.rng);
    if (!type) break;
    const pool = pools.get(type)!;
    const lessonsLeft = lessons - picked.filter(isInflection).length;
    let next: Item | undefined;
    for (const item of pool) {
      if (seen(item.id)) continue;
      // A grammar point waits for its forms. If their lessons have to wait too, a later point takes its place.
      const wanted = (formsFirst && missingForm(item, seen, sameLevel)) || item;
      if (isInflection(wanted) && lessonsLeft <= 0) continue;
      next = wanted;
      break;
    }
    if (next) picked.push(next);
    else delete weights[type];
  }
  return picked;
}

const DAY = 86_400_000;

/** What the learner will probably meet next: reviews due by the day after tomorrow, and the next new items. */
export function upcomingItems(input: BuildInput): Item[] {
  const reviews = dueItems(input.cards, input.now + 2 * DAY).slice(0, 120);
  return [...reviews, ...pickNewItems({ ...input, mode: { type: 'smart' } }, 16)];
}

/**
 * Interleaves intros, their checks and reviews: each new item is checked one or two steps
 * after it is introduced, with reviews in between as spacing.
 */
function arrange(newItems: Item[], reviewItems: Item[], input: BuildInput): Step[] {
  const { rng, sound, cards } = input;
  const steps: Step[] = [];
  const intros = newItems.slice();
  const reviews = reviewItems.slice();
  const pendingChecks: { item: Item; readyAt: number }[] = [];
  const nextId = () => `s${steps.length}`;
  const pushCheck = (item: Item) => steps.push(makeStep(item, checkKind(item, sound, rng), 'check', nextId(), rng));

  while (intros.length > 0 || reviews.length > 0 || pendingChecks.length > 0) {
    if (pendingChecks.length > 0 && pendingChecks[0].readyAt <= steps.length) {
      pushCheck(pendingChecks.shift()!.item);
    } else if (intros.length > 0 && (reviews.length === 0 || steps.length % 2 === 0)) {
      const item = intros.shift()!;
      steps.push(makeStep(item, 'intro', 'intro', nextId(), rng));
      pendingChecks.push({ item, readyAt: steps.length + 1 });
    } else if (reviews.length > 0) {
      const item = reviews.shift()!;
      const reps = cards[item.id]?.reps ?? 0;
      steps.push(makeStep(item, reviewKind(item, reps, sound), 'review', nextId(), rng, reps));
    } else {
      pushCheck(pendingChecks.shift()!.item);
    }
  }
  return steps;
}

/**
 * Extra questions on the block's conjugation lessons, to fill it. No word or sentence comes twice, so a lesson
 * that runs out of them leaves the block a little shorter.
 */
function drills(steps: readonly Step[], input: BuildInput): Step[] {
  const { cards, rng, size } = input;
  const key = (s: Step) => `${s.itemId} ${s.kind} ${s.variant}`;
  const asked = new Set(steps.map(key));
  const lessons = [...new Set(steps.map((s) => s.itemId))].flatMap((id) => {
    const item = getItem(id);
    return item?.type === 'inflection' ? [{ item, reps: cards[id]?.reps ?? 0 }] : [];
  });
  const queue = shuffle(lessons, rng);
  const out: Step[] = [];
  while (queue.length > 0 && steps.length + out.length < size) {
    const lesson = queue.shift()!;
    const { item } = lesson;
    // Words and sentences take turns with the count, so two rounds of the words go through all of them.
    for (let tries = 2 * item.words.length; tries > 0; tries--) {
      lesson.reps += 1;
      const step = makeStep(item, reviewKind(item, lesson.reps, false), 'drill', `d${out.length}`, rng, lesson.reps);
      if (asked.has(key(step))) continue;
      asked.add(key(step));
      out.push(step);
      queue.push(lesson);
      break;
    }
  }
  return out;
}

/** Builds one learning block (學習小節). Returns [] when there is nothing to study for the mode. */
export function buildBlock(input: BuildInput): Step[] {
  const { size, now, cards, mode } = input;
  const filter = (item: Item) => matchesMode(item, mode);
  const allDue = dueItems(cards, now, filter);
  // A lesson that hasn't stuck yet goes first; behind a long queue of words it would hold up the next lesson.
  const due = [...allDue.filter((i) => isPending(i, cards)), ...allDue.filter((i) => !isPending(i, cards))];
  const room = inflectionRoom(input);
  /** Keeps to the conjugation limit: items over it are left for the next block. */
  const withinRoom = (items: Item[], taken = 0) => {
    let left = room - taken;
    return items.filter((item) => !isInflection(item) || left-- > 0);
  };

  let newCount = newItemTarget(input, due.length);
  const reviews = withinRoom(due).slice(0, size - newCount * 2);
  const freeSlots = size - newCount * 2 - reviews.length;
  // Few reviews due: spend the free slots on new material instead.
  if (mode.type !== 'review' && freeSlots > 1) newCount += Math.floor(freeSlots / 2);

  const mixed = room < Infinity;
  const pending = mixed && ITEMS_BY_TYPE.inflection.some((item) => isPending(item, cards));
  const full = reviews.filter(isInflection).length >= room;
  let newItems = pickNewItems(input, newCount, pending || full ? 0 : LESSONS_PER_BLOCK);
  // At the end of a level only conjugation may be left, and its reviews shouldn't hold up the last lessons.
  if (newItems.length === 0 && newCount > 0 && !pending) newItems = pickNewItems(input, 1);
  const used = newItems.length * 2 + reviews.length;
  if (used < size) {
    // Nothing new left (or review-only mode): the rest of what is due, then the weakest learned items early.
    const chosen = new Set(reviews.map((item) => item.id));
    const rest = due.filter((item) => !chosen.has(item.id));
    const early = weakestLearned(cards, now, filter, new Set(due.map((item) => item.id)));
    const asked = [...newItems, ...reviews, ...rest].filter(isInflection).length;
    reviews.push(...[...rest, ...withinRoom(early, asked)].slice(0, size - used));
  }
  const steps = arrange(newItems, reviews, input);
  // There are few conjugation lessons, but each has many words to practise on.
  return [...steps, ...drills(steps, input)];
}
