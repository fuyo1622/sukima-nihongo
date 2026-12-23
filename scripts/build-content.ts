/**
 * Builds src/content/data/*.json from the human-editable sources in /content.
 *
 *   npm run build:content
 *
 * The sources are spreadsheet-friendly TSV files (plus a small text format for grammar);
 * see content/README.md. This script validates everything, assigns stable ids and
 * difficulties, and fails with a list of problems instead of writing bad data.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import subsetFont from 'subset-font';

import { alignRuby, hasKanji, isHiragana, isKana, isKatakana, parseRuby } from '../src/content/text';
import {
  BLANK,
  INFLECT_FORMS,
  LEVELS,
  POS_LABEL,
  type Example,
  type FormRef,
  type GrammarItem,
  type GrammarQuiz,
  type InflectForm,
  type InflectionItem,
  type InflectWord,
  type KanjiItem,
  type KanjiWord,
  type Level,
  type Pos,
  type TrapItem,
  type VocabItem,
} from '../src/content/types';
import { inflect, inflectable, kindOf, wrongForms } from '../src/engine/inflect';
import { LEVEL_BANDS } from '../src/engine/levels';

const ROOT = join(__dirname, '..');
const SRC = join(ROOT, 'content');
const OUT = join(ROOT, 'src', 'content', 'data');
const STUDY_LEVELS = LEVELS.filter((l): l is Exclude<Level, 'kana'> => l !== 'kana');

const errors: string[] = [];
const warnings: string[] = [];

interface Row {
  file: string;
  line: number;
  cols: string[];
}

function readTsv(file: string): Row[] {
  if (!existsSync(file)) return [];
  const text = readFileSync(file, 'utf8').replace(/^﻿/, '');
  return text.split(/\r?\n/).flatMap((raw, i) => {
    if (!raw.trim() || raw.trimStart().startsWith('#')) return [];
    return [{ file: file.slice(ROOT.length + 1), line: i + 1, cols: raw.split('\t').map((c) => c.trim()) }];
  });
}

const at = (row: { file: string; line: number }) => `${row.file}:${row.line}`;

/** Spreads items of one level evenly across the level's difficulty band, in file order. */
function difficulty(level: Level, index: number, count: number): number {
  const [lo, hi] = LEVEL_BANDS[level];
  const t = count <= 1 ? 0.5 : index / (count - 1);
  return Math.round(lo + (hi - lo) * (0.04 + 0.92 * t));
}

const isReading = (s: string) => s.length > 0 && [...s].every((c) => isKana(c) || c === 'ー');

function checkRuby(text: string, where: string): void {
  for (const seg of parseRuby(text)) {
    if (!seg.ruby && /[{}|]/.test(seg.text)) errors.push(`${where}: broken ruby notation in "${text}"`);
    if (seg.ruby && !isReading(seg.ruby)) errors.push(`${where}: ruby "${seg.ruby}" is not kana`);
  }
}

/** `tatoeba:123:author zh:456:author` or `tatoeba:123:author zh:ai` (Chinese not from Tatoeba). */
const SOURCE = /^tatoeba:(\d+):(\S*) zh:(?:(\d+):(\S*)|ai)$/;

function example(ja: string | undefined, zh: string | undefined, where: string, source?: string): Example | undefined {
  if (!ja) return undefined;
  if (!zh) {
    errors.push(`${where}: example has no translation`);
    return undefined;
  }
  checkRuby(ja, where);
  if (!source) return { ja, zh };
  const m = SOURCE.exec(source);
  if (!m) {
    errors.push(`${where}: bad example source "${source}" (use tatoeba:<id>:<author> zh:<id>:<author> or zh:ai)`);
    return { ja, zh };
  }
  const [, id, author, zhId, zhAuthor] = m;
  return {
    ja,
    zh,
    source: {
      id: Number(id),
      ...(author && { author }),
      ...(zhId && { zhId: Number(zhId) }),
      ...(zhAuthor && { zhAuthor }),
    },
  };
}

// ---------------------------------------------------------------------------

function buildVocab(): VocabItem[] {
  const out: VocabItem[] = [];
  const seen = new Map<string, string>();
  for (const level of STUDY_LEVELS) {
    const rows = readTsv(join(SRC, 'vocab', `${level.toLowerCase()}.tsv`));
    const kept: Omit<VocabItem, 'd'>[] = [];
    for (const row of rows) {
      const [word, reading, meaning, pos, exJa, exZh, note, exSource] = row.cols;
      const where = at(row);
      if (!word || !reading || !meaning || !pos) {
        errors.push(`${where}: vocab needs word, reading, meaning, pos`);
        continue;
      }
      if (!isReading(reading)) errors.push(`${where}: reading "${reading}" must be kana`);
      if (!(pos in POS_LABEL)) errors.push(`${where}: unknown pos "${pos}"`);
      const key = `${word}:${reading}`;
      if (seen.has(key)) {
        warnings.push(`${where}: ${word}（${reading}）already in ${seen.get(key)}, skipped`);
        continue;
      }
      seen.set(key, where);
      const ruby = alignRuby(word, reading);
      if (hasKanji(word) && ruby === `{${word}|${reading}}` && [...word].some(isKana)) {
        warnings.push(`${where}: could not align reading for ${word}（${reading}）`);
      }
      kept.push({
        id: `v:${key}`,
        type: 'vocab',
        level,
        word,
        reading,
        ruby,
        meaning,
        pos: pos as Pos,
        example: example(exJa, exZh, where, exSource),
        note: note || undefined,
      });
    }
    kept.forEach((item, i) => out.push({ ...item, d: difficulty(level, i, kept.length) }));
  }
  return out;
}

function splitList(s: string | undefined): string[] {
  if (!s || s === '-') return [];
  return s
    .split(/[,、]/)
    .map((x) => x.trim())
    .filter(Boolean);
}

function buildKanji(): KanjiItem[] {
  const out: KanjiItem[] = [];
  const seen = new Map<string, string>();
  for (const level of STUDY_LEVELS) {
    const rows = readTsv(join(SRC, 'kanji', `${level.toLowerCase()}.tsv`));
    const kept: Omit<KanjiItem, 'd'>[] = [];
    for (const row of rows) {
      const [kanji, trad, onRaw, kunRaw, meaning, wordsRaw, note] = row.cols;
      const where = at(row);
      if (!kanji || !meaning) {
        errors.push(`${where}: kanji needs kanji and meaning`);
        continue;
      }
      if ([...kanji].length !== 1) errors.push(`${where}: "${kanji}" is not a single character`);
      if (seen.has(kanji)) {
        warnings.push(`${where}: ${kanji} already in ${seen.get(kanji)}, skipped`);
        continue;
      }
      seen.set(kanji, where);
      const tradForm = trad && trad !== '-' ? trad : undefined;
      if (tradForm && ([...tradForm].length !== 1 || tradForm === kanji)) {
        errors.push(`${where}: traditional form "${tradForm}" must be one different character`);
      }
      const on = splitList(onRaw);
      const kun = splitList(kunRaw);
      for (const r of on) if (![...r].every((c) => isKatakana(c))) errors.push(`${where}: on'yomi "${r}" must be katakana`);
      for (const r of kun) {
        if (![...r.replace(/[.\-]/g, '')].every((c) => isHiragana(c))) {
          errors.push(`${where}: kun'yomi "${r}" must be hiragana`);
        }
      }
      if (on.length + kun.length === 0) errors.push(`${where}: ${kanji} has no readings`);
      const words: KanjiWord[] = [];
      for (const w of (wordsRaw ?? '').split('/').map((s) => s.trim()).filter(Boolean)) {
        const [word, reading, wordMeaning] = w.split(':').map((s) => s.trim());
        if (!word || !reading || !wordMeaning || !isReading(reading)) {
          errors.push(`${where}: bad example word "${w}" (use 語:よみ:意思)`);
          continue;
        }
        if (!word.includes(kanji)) warnings.push(`${where}: example ${word} does not contain ${kanji}`);
        words.push({ word, reading, meaning: wordMeaning });
      }
      kept.push({ id: `k:${kanji}`, type: 'kanji', level, kanji, trad: tradForm, on, kun, meaning, words, note: note || undefined });
    }
    kept.forEach((item, i) => out.push({ ...item, d: difficulty(level, i, kept.length) }));
  }
  return out;
}

interface Line {
  where: string;
  /** `@ id` lines have the key "@". */
  key: string;
  value: string;
}

/** Reads the "@ id" + "key: value" format of the grammar and inflection sources. */
function readBlocks(file: string): Line[][] {
  if (!existsSync(file)) return [];
  const rel = file.slice(ROOT.length + 1);
  const blocks: Line[][] = [];
  readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    const where = `${rel}:${i + 1}`;
    if (!line || line.startsWith('#')) return;
    if (line.startsWith('@')) {
      blocks.push([{ where, key: '@', value: line.slice(1).trim() }]);
      return;
    }
    const block = blocks[blocks.length - 1];
    const colon = line.indexOf(':');
    const value = line.slice(colon + 1).trim();
    if (!block) errors.push(`${where}: text before the first "@ id" line`);
    else if (colon < 0 || !value) errors.push(`${where}: expected "key: value"`);
    else block.push({ where, key: line.slice(0, colon).trim(), value });
  });
  return blocks;
}

/** `sentence with one ＿＿ = answer | wrong | wrong | wrong = translation` */
function quiz(value: string, where: string): GrammarQuiz | undefined {
  const [ja, opts, zh] = value.split(' = ').map((s) => s.trim());
  const [answer, ...distractors] = (opts ?? '').split(' | ').map((s) => s.trim());
  if (!ja || !answer) {
    errors.push(`${where}: quiz needs "sentence = answer | wrong | wrong | wrong"`);
    return undefined;
  }
  if (ja.split(BLANK).length !== 2) errors.push(`${where}: quiz needs exactly one ${BLANK}`);
  if (distractors.length !== 3) errors.push(`${where}: quiz needs 3 wrong options, got ${distractors.length}`);
  if (distractors.includes(answer)) errors.push(`${where}: answer "${answer}" is also a wrong option`);
  if (new Set(distractors).size !== distractors.length) errors.push(`${where}: duplicate wrong options`);
  checkRuby(ja, where);
  return { ja, answer, distractors, zh: zh || undefined };
}

function exampleLine(value: string, where: string): Example | undefined {
  const [ja, zh] = value.split(' = ').map((s) => s.trim());
  return example(ja, zh, where);
}

const isFormRef = (s: string): s is FormRef => {
  const [kind, form] = s.split('.');
  return (kind === 'verb' || kind === 'adj') && INFLECT_FORMS.includes(form as InflectForm);
};

/** Verb forms named in a 接續 line, e.g. 動詞て形 + ください. Adjective forms are listed with `forms:`. */
const NAMED_FORMS: [RegExp, FormRef[]][] = [
  [/ます形/, ['verb.masu']],
  [/て形|ている形/, ['verb.te']],
  [/た形/, ['verb.ta']],
  [/ない形/, ['verb.nai']],
  [/ば形/, ['verb.ba']],
  [/可能形/, ['verb.potential']],
  [/意向形/, ['verb.volitional']],
  [/受身形/, ['verb.passive']],
  [/使役形/, ['verb.causative']],
  [/普通形/, ['verb.nai', 'verb.ta']],
];

function formsIn(form: string | undefined, extra: string | undefined, where: string): FormRef[] | undefined {
  const listed = (extra ?? '').split(/\s+/).filter(Boolean);
  for (const ref of listed) if (!isFormRef(ref)) errors.push(`${where}: unknown form "${ref}" (use verb.te, adj.nai…)`);
  const named = NAMED_FORMS.flatMap(([re, refs]) => (form && re.test(form) ? refs : []));
  const refs = [...new Set([...listed.filter(isFormRef), ...named])];
  return refs.length > 0 ? refs : undefined;
}

/**
 * Grammar source format (one block per point):
 *
 *   @ n5-te-mo-ii
 *   pattern: 〜てもいい
 *   meaning: 可以～（許可）
 *   form: 動詞て形 + もいい
 *   forms: verb.te                 (optional: inflections to learn first, besides those named in form)
 *   explain: …
 *   ex: {写真|しゃしん}を{撮|と}ってもいいですか。 = 可以拍照嗎？
 *   q: ここで{写真|しゃしん}を{撮|と}って＿＿いいですか。 = も | は | が | を = 可以在這裡拍照嗎？
 */
function buildGrammar(): GrammarItem[] {
  const out: GrammarItem[] = [];
  const ids = new Set<string>();
  for (const level of STUDY_LEVELS) {
    const kept: Omit<GrammarItem, 'd'>[] = [];
    for (const [head, ...lines] of readBlocks(join(SRC, 'grammar', `${level.toLowerCase()}.txt`))) {
      const id = `g:${head.value}`;
      const text: Partial<Record<'pattern' | 'meaning' | 'form' | 'explain' | 'forms', string>> = {};
      const examples: Example[] = [];
      const quizzes: GrammarQuiz[] = [];
      for (const { key, value, where } of lines) {
        if (key === 'pattern' || key === 'meaning' || key === 'form' || key === 'explain' || key === 'forms') {
          text[key] = value;
        } else if (key === 'ex') {
          const ex = exampleLine(value, where);
          if (ex) examples.push(ex);
        } else if (key === 'q') {
          const q = quiz(value, where);
          if (q) quizzes.push(q);
        } else {
          errors.push(`${where}: unknown key "${key}"`);
        }
      }
      const { where } = head;
      if (ids.has(id)) errors.push(`${where}: duplicate grammar id ${id}`);
      ids.add(id);
      if (!text.pattern || !text.meaning || !text.explain) errors.push(`${where}: ${id} needs pattern, meaning, explain`);
      if (examples.length === 0) errors.push(`${where}: ${id} has no examples`);
      if (quizzes.length === 0) errors.push(`${where}: ${id} has no quizzes`);
      kept.push({
        id,
        type: 'grammar',
        level,
        pattern: text.pattern ?? '',
        meaning: text.meaning ?? '',
        form: text.form,
        explain: text.explain ?? '',
        examples,
        quizzes,
        forms: formsIn(text.form, text.forms, where),
      });
    }
    kept.forEach((item, i) => out.push({ ...item, d: difficulty(level, i, kept.length) }));
  }
  return out;
}

/**
 * 動詞・形容詞變化, in the same block format (content/inflection/*.txt):
 *
 *   @ n5-te-nde
 *   form: te
 *   title: て形：む・ぶ・ぬ → んで
 *   use: 連接動作，或接〜てください…
 *   explain: …
 *   rule: む → んで = 飲む
 *   ex: {本|ほん}を{読|よ}んでください。 = 請看書。
 *   words: 読む 遊ぶ 休む
 *   q: {薬|くすり}を＿＿ください。 = 飲む: 飲んで | 飲みて | 飲んて | 飲って = 請吃藥。
 *
 * Words come from the vocabulary (at the lesson's level or below), so their reading, type and meaning are
 * already known, and the engine works out every form: a quiz answer that is not the right form is an error.
 */
function buildInflections(vocab: VocabItem[], grammar: GrammarItem[]): InflectionItem[] {
  const known = new Map<string, { word: InflectWord; level: Level }>();
  // Later entries don't replace earlier ones: spellings first, then readings (きれい for 綺麗).
  const add = (key: string, word: InflectWord, level: Level) => {
    if (!known.has(key)) known.set(key, { word, level });
  };
  const inflecting = vocab.flatMap((v) => {
    const word = inflectable(v);
    return word ? [{ word, level: v.level }] : [];
  });
  for (const { word, level } of inflecting) add(word.word, word, level);
  for (const { word, level } of inflecting) add(word.reading, { ...word, word: word.reading }, level);

  const find = (token: string, level: Level, where: string): InflectWord[] => {
    const hit = known.get(token);
    if (!hit) {
      errors.push(`${where}: 「${token}」 is not a verb or adjective in content/vocab`);
      return [];
    }
    if (LEVELS.indexOf(hit.level) > LEVELS.indexOf(level)) {
      errors.push(`${where}: 「${token}」 is ${hit.level}, above this ${level} lesson`);
    }
    return [hit.word];
  };

  const out: InflectionItem[] = [];
  const ids = new Set<string>();
  for (const level of STUDY_LEVELS) {
    const kept: Omit<InflectionItem, 'd'>[] = [];
    for (const [head, ...lines] of readBlocks(join(SRC, 'inflection', `${level.toLowerCase()}.txt`))) {
      const { where } = head;
      const id = `i:${head.value}`;
      if (ids.has(id)) errors.push(`${where}: duplicate inflection id ${id}`);
      ids.add(id);
      const text: Partial<Record<'form' | 'title' | 'use' | 'explain', string>> = {};
      const item: Omit<InflectionItem, 'd' | 'kind' | 'form' | 'title' | 'use' | 'explain'> = {
        id,
        type: 'inflection',
        level,
        rules: [],
        examples: [],
        words: [],
        quizzes: [],
      };
      const form = lines.find((l) => l.key === 'form')?.value as InflectForm;
      if (!INFLECT_FORMS.includes(form)) {
        errors.push(`${where}: ${id} has no valid form (${form}); use one of ${INFLECT_FORMS.join(' ')}`);
        continue;
      }
      for (const { key, value, where: at } of lines) {
        if (key === 'form' || key === 'title' || key === 'use' || key === 'explain') {
          text[key] = value;
        } else if (key === 'rule') {
          const [rule, words] = value.split(' = ').map((s) => s.trim());
          if (!words) errors.push(`${at}: rule needs sample words: "rule = 飲む"`);
          item.rules.push({ text: rule, words: (words ?? '').split(/\s+/).flatMap((w) => (w ? find(w, level, at) : [])) });
        } else if (key === 'words') {
          item.words.push(...value.split(/\s+/).flatMap((w) => find(w, level, at)));
        } else if (key === 'ex') {
          const ex = exampleLine(value, at);
          if (ex) item.examples.push(ex);
        } else if (key === 'q') {
          const m = /^(.+ = )(\S+): (.+)$/.exec(value);
          const q = m && quiz(m[1] + m[3], at);
          if (!m || !q) {
            errors.push(`${at}: quiz needs "sentence = 原形: answer | wrong | wrong | wrong = translation"`);
            continue;
          }
          const [word] = find(m[2], level, at);
          if (!word) continue;
          const right = inflect(word, form);
          if (q.answer !== right?.word) errors.push(`${at}: ${form} of ${word.word} is 「${right?.word}」, not 「${q.answer}」`);
          item.quizzes.push({ ...q, word });
        } else {
          errors.push(`${at}: unknown key "${key}"`);
        }
      }
      if (!text.title || !text.use || !text.explain) errors.push(`${where}: ${id} needs title, use, explain`);
      if (item.rules.length === 0 || item.examples.length === 0) errors.push(`${where}: ${id} needs rules and examples`);
      if (item.words.length < 4) errors.push(`${where}: ${id} needs at least 4 words`);
      if (form !== 'group' && item.quizzes.length === 0) errors.push(`${where}: ${id} has no quizzes`);
      if (new Set(item.words.map((w) => w.word)).size !== item.words.length) errors.push(`${where}: ${id} repeats a word`);
      const all = [...item.words, ...item.rules.flatMap((r) => r.words), ...item.quizzes.map((q) => q.word)];
      const kinds = new Set(all.map(kindOf));
      if (kinds.size > 1) errors.push(`${where}: ${id} mixes verbs and adjectives; split it`);
      if (form !== 'group') {
        for (const w of all) {
          if (!inflect(w, form)) errors.push(`${where}: ${w.word} has no ${form} form`);
          else if (wrongForms(w, form).length < 3) errors.push(`${where}: too few wrong options for ${w.word}`);
        }
      }
      kept.push({
        ...item,
        kind: [...kinds][0] ?? 'verb',
        form,
        title: text.title ?? '',
        use: text.use ?? '',
        explain: text.explain ?? '',
      });
    }
    kept.forEach((item, i) => out.push({ ...item, d: difficulty(level, i, kept.length) }));
  }

  // A grammar point can only ask for forms that are taught at its level or below.
  for (const g of grammar) {
    for (const ref of g.forms ?? []) {
      const lessons = out.filter((i) => `${i.kind}.${i.form}` === ref);
      if (!lessons.some((i) => LEVELS.indexOf(i.level) <= LEVELS.indexOf(g.level))) {
        errors.push(`${g.id}: no lesson at ${g.level} or below teaches ${ref}`);
      }
    }
  }
  return out;
}

function buildTraps(): TrapItem[] {
  const rows = readTsv(join(SRC, 'traps.tsv'));
  const byLevel = new Map<Level, Omit<TrapItem, 'd'>[]>();
  const seen = new Set<string>();
  for (const row of rows) {
    const [word, reading, levelRaw, meaning, trap, exJa, exZh] = row.cols;
    const where = at(row);
    const level = levelRaw as Level;
    if (!word || !reading || !meaning || !trap || !STUDY_LEVELS.includes(level as Exclude<Level, 'kana'>)) {
      errors.push(`${where}: trap needs word, reading, level (N5–N1), meaning, trap`);
      continue;
    }
    if (!isReading(reading)) errors.push(`${where}: reading "${reading}" must be kana`);
    if (seen.has(word)) {
      errors.push(`${where}: duplicate trap ${word}`);
      continue;
    }
    seen.add(word);
    const list = byLevel.get(level) ?? [];
    list.push({
      id: `t:${word}`,
      type: 'trap',
      level,
      word,
      reading,
      ruby: alignRuby(word, reading),
      meaning,
      trap,
      example: example(exJa, exZh, where),
    });
    byLevel.set(level, list);
  }
  const out: TrapItem[] = [];
  for (const level of STUDY_LEVELS) {
    const list = byLevel.get(level) ?? [];
    list.forEach((item, i) => out.push({ ...item, d: difficulty(level, i, list.length) }));
  }
  return out;
}

function write(name: string, items: object[]): void {
  // One item per line: compact, but still readable in diffs.
  const body = items.map((item) => JSON.stringify(item)).join(',\n');
  writeFileSync(join(OUT, `${name}.json`), `[\n${body}\n]\n`);
}

// ---------------------------------------------------------------------------
// Japanese font subset for Android.
//
// iOS ships Hiragino Sans, but Android picks CJK glyphs by system locale, so on a Traditional
// Chinese phone 直・骨・述… would be drawn in their Chinese forms. The app therefore bundles
// Noto Sans JP (SIL OFL 1.1), cut down to the characters it actually shows in Japanese.

const FONT_SRC = join(ROOT, 'node_modules', '@expo-google-fonts', 'noto-sans-jp');
const FONT_OUT = join(ROOT, 'assets', 'fonts');
const FONT_WEIGHTS = [
  { src: join('400Regular', 'NotoSansJP_400Regular.ttf'), out: 'NotoSansJP-Regular.ttf' },
  { src: join('700Bold', 'NotoSansJP_700Bold.ttf'), out: 'NotoSansJP-Bold.ttf' },
];
/** Japanese text in the UI itself (everything else comes from the content). */
const UI_JAPANESE = 'スキマ日語すごい！お疲れさま！がんばろう！';

function range(from: number, to: number): string {
  let s = '';
  for (let c = from; c <= to; c++) s += String.fromCodePoint(c);
  return s;
}

function japaneseCharacters(): string {
  const parts: string[] = [
    range(0x20, 0x7e), // ASCII
    range(0x3000, 0x303f), // CJK punctuation 、。「」〜
    range(0x3041, 0x30ff), // hiragana and katakana
    range(0xff01, 0xff5e), // full-width forms （）！？＿
    UI_JAPANESE,
  ];
  for (const v of [...vocab, ...traps]) parts.push(v.word, v.reading, v.example?.ja ?? '');
  for (const k of kanji) parts.push(k.kanji, ...k.on, ...k.kun, ...k.words.flatMap((w) => [w.word, w.reading]));
  for (const g of grammar) {
    parts.push(g.pattern, g.form ?? '', ...g.examples.map((e) => e.ja));
    for (const q of g.quizzes) parts.push(q.ja, q.answer, ...q.distractors);
  }
  for (const i of inflections) {
    parts.push(...i.examples.map((e) => e.ja));
    for (const w of [...i.words, ...i.rules.flatMap((r) => r.words)]) parts.push(w.word, w.reading);
    for (const q of i.quizzes) parts.push(q.ja, q.answer, ...q.distractors, q.word.word);
  }
  return [...new Set([...parts.join('')])].sort().join('');
}

async function buildFonts(): Promise<void> {
  if (!existsSync(FONT_SRC)) {
    console.warn('warning: @expo-google-fonts/noto-sans-jp not installed; Android font subset not updated');
    return;
  }
  const chars = japaneseCharacters();
  const manifest = join(FONT_OUT, 'NotoSansJP.chars.txt');
  const upToDate =
    existsSync(manifest) &&
    readFileSync(manifest, 'utf8') === chars &&
    FONT_WEIGHTS.every((f) => existsSync(join(FONT_OUT, f.out)));
  if (upToDate) {
    console.log(`font   ${[...chars].length} characters, subset unchanged`);
    return;
  }
  mkdirSync(FONT_OUT, { recursive: true });
  for (const f of FONT_WEIGHTS) {
    const subset = await subsetFont(readFileSync(join(FONT_SRC, f.src)), chars, { targetFormat: 'sfnt' });
    writeFileSync(join(FONT_OUT, f.out), subset);
    console.log(`font   ${f.out}: ${(subset.length / 1024).toFixed(0)} KB`);
  }
  copyFileSync(join(FONT_SRC, 'LICENSE_FONT'), join(FONT_OUT, 'OFL.txt'));
  writeFileSync(manifest, chars);
  console.log(`font   ${[...chars].length} characters`);
}

const vocab = buildVocab();
const kanji = buildKanji();
const grammar = buildGrammar();
const traps = buildTraps();
const inflections = buildInflections(vocab, grammar);

for (const w of warnings) console.warn(`warning: ${w}`);
if (errors.length > 0) {
  for (const e of errors) console.error(`error: ${e}`);
  console.error(`\n${errors.length} error(s); nothing written.`);
  process.exit(1);
}

mkdirSync(OUT, { recursive: true });
write('vocab', vocab);
write('kanji', kanji);
write('grammar', grammar);
write('traps', traps);
write('inflections', inflections);

const count = (items: { level: Level }[], level: Level) => items.filter((i) => i.level === level).length;
const TABLES = [vocab, kanji, grammar, traps, inflections];
console.log('level  vocab  kanji grammr  traps inflec');
for (const level of STUDY_LEVELS) {
  const cells = TABLES.map((items) => String(count(items, level)).padStart(6));
  console.log(`${level.padEnd(5)}${cells.join(' ')}`);
}
console.log(`total${TABLES.map((items) => String(items.length).padStart(6)).join(' ')}`);

buildFonts().catch((e) => {
  console.error('error: could not build the Android font subset', e);
  process.exit(1);
});
