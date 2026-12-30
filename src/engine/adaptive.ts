import type { Level, Skill } from '../content/types';
import { LEVEL_BANDS, levelForTheta } from './levels';

/** Skills with a level of their own; kana come before all levels. */
export const LEVEL_SKILLS = ['vocab', 'kanji', 'grammar'] as const;
export type LevelSkill = (typeof LEVEL_SKILLS)[number];

/**
 * Learner ability per skill (θ, same 0–1000 scale as item difficulty), updated Elo-style
 * after every graded answer. `pace` scales how many new items a block introduces.
 */
export interface Ability {
  theta: Record<Skill, number>;
  n: Record<Skill, number>;
  pace: number;
  /**
   * Item difficulty where the learner started (their stated level or the placement test). Easier items were
   * known already and are never introduced; everything from here on is, one level after the other.
   */
  start: number;
  /** Per skill: items easier than this are skipped, because the learner kept finding the blocks too easy. */
  skipped: Record<LevelSkill, number>;
  /** How many blocks in a row the learner found 太簡單. */
  easyStreak: number;
}

/** A start at or above this skips the kana. */
export const KANA_DONE = LEVEL_BANDS.kana[1];
const KANA_SKIPPED = 400;

/** How far below θ a learner starts, so the first items are ones they can nearly all answer. */
const WINDOW_BELOW = 120;

const zero = (): Record<Skill, number> => ({ kana: 0, vocab: 0, kanji: 0, grammar: 0 });

function clamp(x: number, lo = 0, hi = 1000): number {
  return Math.min(hi, Math.max(lo, x));
}

/** What a new learner has skipped: nothing. */
export const NOTHING_SKIPPED = { skipped: { vocab: 0, kanji: 0, grammar: 0 }, easyStreak: 0 };

/** The easiest item of a skill that is still introduced. */
export function floorOf(a: Ability, skill: LevelSkill): number {
  return Math.max(a.start, a.skipped[skill]);
}

/** Where to start with an ability of θ: one window below it, but not below its level. */
export function startFor(theta: number): number {
  return Math.max(LEVEL_BANDS[levelForTheta(theta)][0], theta - WINDOW_BELOW);
}

/** Starting ability when the learner tells us their level. */
export function abilityForLevel(level: Level): Ability {
  if (level === 'kana') {
    const t = LEVEL_BANDS.N5[0] + WINDOW_BELOW;
    return { theta: { kana: 0, vocab: t, kanji: t, grammar: t }, n: zero(), pace: 1, start: 0, ...NOTHING_SKIPPED };
  }
  // Put θ one window above the band start so the first new items are the level's easiest.
  return abilityFromTheta(LEVEL_BANDS[level][0] + WINDOW_BELOW);
}

/** Ability from a placement-test estimate. */
export function abilityFromTheta(theta: number): Ability {
  if (theta < KANA_DONE) return abilityForLevel('kana');
  const t = clamp(theta);
  const skills = { kana: KANA_SKIPPED, vocab: t, kanji: t, grammar: t };
  return { theta: skills, n: zero(), pace: 1, start: startFor(t), ...NOTHING_SKIPPED };
}

export const DEFAULT_ABILITY: Ability = abilityForLevel('kana');

const SCALE = 60;
/** Items right at θ are expected to be answered correctly ~70% of the time after teaching. */
const OFFSET = 50;

export function expectedScore(theta: number, d: number): number {
  return 1 / (1 + Math.exp(-(theta - d + OFFSET) / SCALE));
}

/** Answers in a skill before its θ can say that the learner started too high. */
const ENOUGH_ANSWERS = 10;

/**
 * Someone who started too high, or skipped too much, keeps missing questions until θ falls below that point. It
 * then moves down for good, so the basics in between are taught before the level goes on.
 */
function bringBackBasics(a: Ability): Ability {
  const known = LEVEL_SKILLS.filter((skill) => a.n[skill] >= ENOUGH_ANSWERS);
  if (known.length === 0) return a;
  const average = known.reduce((sum, skill) => sum + a.theta[skill], 0) / known.length;
  const start = average < a.start ? Math.max(LEVEL_BANDS.N5[0], startFor(average)) : a.start;
  const skipped = { ...a.skipped };
  for (const skill of known) skipped[skill] = Math.min(skipped[skill], a.theta[skill]);
  return { ...a, start, skipped };
}

/**
 * Elo update. `score` is 1 (correct), ~0.7 (correct but slow) or 0 (wrong). The step size
 * shrinks as we observe more answers, so early estimates move fast and later ones settle.
 */
export function updateAbility(a: Ability, skill: Skill, d: number, score: number, weight = 1): Ability {
  const n = a.n[skill];
  const k = weight * Math.max(10, 48 / Math.sqrt(1 + n / 8));
  const theta = clamp(a.theta[skill] + k * (score - expectedScore(a.theta[skill], d)));
  return bringBackBasics({ ...a, theta: { ...a.theta, [skill]: theta }, n: { ...a.n, [skill]: n + 1 } });
}

export type BlockFeedback = 'easy' | 'ok' | 'hard';

/** End-of-block "too easy / just right / too hard" button: how much new material a block brings. */
export function applyFeedback(a: Ability, skills: readonly Skill[], feedback: BlockFeedback): Ability {
  if (feedback === 'ok') return a;
  const delta = feedback === 'easy' ? 40 : -40;
  const theta = { ...a.theta };
  for (const skill of new Set(skills)) {
    if (skill === 'kana') continue;
    theta[skill] = clamp(theta[skill] + delta);
  }
  const pace = clamp(a.pace + (feedback === 'easy' ? 0.15 : -0.2), 0.5, 1.5);
  return bringBackBasics({ ...a, theta, pace });
}
