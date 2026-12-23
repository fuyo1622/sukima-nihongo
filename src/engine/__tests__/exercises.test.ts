import { getItem, ITEMS_BY_TYPE, KANJI_ITEMS } from '../../content';
import type { InflectionItem, Item, VocabItem } from '../../content/types';
import {
  buildQuestion,
  checkKind,
  glossNamesItself,
  makeStep,
  meaningsClash,
  playableKind,
  readingMutations,
  reshuffled,
  reviewKind,
  type ExerciseKind,
} from '../exercises';
import { inflect, optionText } from '../inflect';
import { mulberry32 } from '../random';

const KINDS: Record<Item['type'], ExerciseKind[]> = {
  kana: ['kana_read', 'kana_pick', 'kana_listen'],
  vocab: ['vocab_meaning', 'vocab_reading', 'vocab_word', 'vocab_listen'],
  kanji: ['kanji_meaning', 'kanji_reading', 'kanji_form'],
  grammar: ['grammar_cloze'],
  trap: ['trap_meaning'],
  inflection: ['inflect_form', 'inflect_cloze'],
};

function correctValue(item: Item, kind: ExerciseKind): string[] {
  switch (item.type) {
    case 'kana':
      return kind === 'kana_read' ? [item.romaji] : [item.kana];
    case 'vocab':
      if (kind === 'vocab_reading') return [item.reading];
      if (kind === 'vocab_word') return [item.word];
      return [item.meaning];
    case 'kanji':
      if (kind === 'kanji_form' && item.trad) return [item.trad];
      if (kind === 'kanji_reading') return [...item.on, ...item.kun.map((k) => k.replace(/[.\-]/g, ''))];
      return [item.meaning];
    case 'grammar':
      return item.quizzes.map((q) => q.answer);
    case 'trap':
      return [item.meaning];
    case 'inflection':
      if (kind === 'inflect_cloze') return item.quizzes.map((q) => q.answer);
      return item.words.map((w) => optionText(w, inflect(w, item.form)!));
  }
}

describe('buildQuestion', () => {
  const rng = mulberry32(42);

  it.each(Object.keys(KINDS) as Item['type'][])('builds valid multiple choice for %s items', (type) => {
    // 動詞分類 has its own exercise, tested below.
    const items = ITEMS_BY_TYPE[type].filter((item) => item.type !== 'inflection' || item.form !== 'group');
    // Every 7th item keeps the test fast while covering all levels.
    for (let i = 0; i < items.length; i += 7) {
      const item = items[i];
      for (const kind of KINDS[type]) {
        const q = buildQuestion(item, kind, rng);
        expect(q.options.length).toBe(4);
        expect(new Set(q.options).size).toBe(q.options.length);
        expect(q.answer).toBeGreaterThanOrEqual(0);
        expect(correctValue(item, kind)).toContain(q.options[q.answer]);
      }
    }
  });

  it('never offers a distractor that shares a sense with the answer', () => {
    for (const item of ITEMS_BY_TYPE.vocab.slice(0, 200)) {
      const q = buildQuestion(item, 'vocab_meaning', rng);
      q.options.forEach((option, i) => {
        if (i !== q.answer) expect(meaningsClash(option, q.options[q.answer])).toBe(false);
      });
    }
  });

  it('rotates grammar quiz sentences with the review count', () => {
    const item = ITEMS_BY_TYPE.grammar[0];
    if (item.type !== 'grammar' || item.quizzes.length < 2) return;
    expect(buildQuestion(item, 'grammar_cloze', rng, 0).variant).toBe(0);
    expect(buildQuestion(item, 'grammar_cloze', rng, 1).variant).toBe(1);
  });
});

describe('inflection questions', () => {
  const rng = mulberry32(3);
  const lesson = (id: string) => getItem(`i:${id}`) as InflectionItem;

  it('asks for every drill word in turn, alternating with sentences', () => {
    const te = lesson('n5-te-tte');
    expect(checkKind(te, true, rng)).toBe('inflect_form');
    const asked = Array.from({ length: 2 * te.words.length }, (_, reps) => {
      const kind = reviewKind(te, reps, true);
      return { kind, q: buildQuestion(te, kind, rng, reps) };
    });
    expect(asked.map((a) => a.kind).slice(0, 4)).toEqual(['inflect_form', 'inflect_cloze', 'inflect_form', 'inflect_cloze']);
    const words = asked.filter((a) => a.kind === 'inflect_form').map((a) => a.q.variant);
    expect(new Set(words).size).toBe(te.words.length);
    const sentences = asked.filter((a) => a.kind === 'inflect_cloze').map((a) => a.q.variant);
    expect(new Set(sentences).size).toBe(te.quizzes.length);
  });

  it('gives every word of every lesson four different options with one right answer', () => {
    for (const item of ITEMS_BY_TYPE.inflection) {
      if (item.type !== 'inflection' || item.form === 'group') continue;
      item.words.forEach((word, i) => {
        const q = buildQuestion(item, 'inflect_form', rng, 2 * i);
        const right = inflect(word, item.form)!;
        expect(q.options[q.answer]).toBe(optionText(word, right));
        expect(new Set(q.options).size).toBe(4);
      });
    }
  });

  it('asks 来る in kana, where the difference shows', () => {
    const nai = lesson('n5-nai-ichidan');
    const q = buildQuestion(nai, 'inflect_form', rng, 2 * nai.words.findIndex((w) => w.word === '来る'));
    expect(q.options[q.answer]).toBe('こない');
    expect(q.options).toContain('きない');
  });

  it('asks which type a verb is, with the types always in the same order', () => {
    const groups = lesson('n5-groups');
    expect(checkKind(groups, true, rng)).toBe('inflect_group');
    const type = (word: string) => {
      const q = buildQuestion(groups, 'inflect_group', rng, groups.words.findIndex((w) => w.word === word));
      expect(q.options).toEqual(['五段動詞', '一段動詞', '不規則動詞']);
      return q.options[q.answer];
    };
    expect(['帰る', '着る', '来る', '勉強する'].map(type)).toEqual(['五段動詞', '一段動詞', '不規則動詞', '不規則動詞']);
    const step = makeStep(groups, 'inflect_group', 'review', 's1', rng, 3);
    expect(reshuffled(step, 's1r', rng)).toMatchObject({ role: 'retry', options: step.options, answer: step.answer });
  });
});

describe('readingMutations', () => {
  it('produces near misses around long vowels, っ and voicing', () => {
    const m = readingMutations('がっこう');
    expect(m).toEqual(expect.arrayContaining(['がこう', 'かっこう', 'がっこ']));
    expect(m).not.toContain('がっこう');
  });

  it('adds and removes long vowels', () => {
    expect(readingMutations('おばさん')).toEqual(expect.arrayContaining(['おうばさん']));
    expect(readingMutations('せんせい')).toContain('せんせ');
    expect(readingMutations('コーヒー')).toEqual(expect.arrayContaining(['コヒー', 'コーヒ']));
  });

  it('toggles small ゃゅょ', () => {
    expect(readingMutations('きょう')).toContain('きよう');
  });
});

describe('exercise selection', () => {
  const rng = mulberry32(7);
  const kanjiWord = getItem('v:学生:がくせい')!;
  const kanaWord = getItem('v:ありがとうございます:ありがとうございます')!;

  it('checks the reading of kanji words and the meaning of kana words when silent', () => {
    expect(checkKind(kanjiWord, false, rng)).toBe('vocab_reading');
    expect(checkKind(kanaWord, false, rng)).toBe('vocab_meaning');
  });

  it('never picks listening exercises without sound', () => {
    for (let reps = 0; reps < 8; reps++) {
      expect(['kana_listen', 'vocab_listen']).not.toContain(reviewKind(kanjiWord, reps, false));
    }
  });

  it('never asks the meaning of a word or kanji whose Chinese gloss is the word itself', () => {
    const school = getItem('v:学校:がっこう') as VocabItem; // 「學校」
    const study = getItem('v:勉強:べんきょう') as VocabItem; // 「讀書；學習」
    const fire = KANJI_ITEMS.find((k) => k.kanji === '火')!; // 「火」
    const gaku = KANJI_ITEMS.find((k) => k.kanji === '学')!; // 學, 「學習」
    expect(glossNamesItself(school.word, school.meaning)).toBe(true);
    expect(glossNamesItself(study.word, study.meaning)).toBe(false);
    const kinds = (item: Item, sound: boolean) => new Set(Array.from({ length: 6 }, (_, r) => reviewKind(item, r, sound)));
    expect([...kinds(school, false)]).toEqual(['vocab_reading']);
    expect([...kinds(school, true)].sort()).toEqual(['vocab_listen', 'vocab_reading']);
    expect(kinds(study, false)).toEqual(new Set(['vocab_reading', 'vocab_word', 'vocab_meaning']));
    expect(kinds(fire, false)).toEqual(new Set(['kanji_reading']));
    expect(kinds(gaku, false)).toEqual(new Set(['kanji_reading', 'kanji_form', 'kanji_meaning']));
  });

  it('maps listening exercises to silent twins with the same options', () => {
    expect(playableKind('vocab_listen', false)).toBe('vocab_meaning');
    expect(playableKind('kana_listen', false)).toBe('kana_pick');
    expect(playableKind('vocab_listen', true)).toBe('vocab_listen');
    expect(playableKind('grammar_cloze', false)).toBe('grammar_cloze');
  });

  it('reshuffles a retry without changing the correct answer', () => {
    const q = buildQuestion(kanjiWord, 'vocab_meaning', rng);
    const step = { id: 's1', itemId: kanjiWord.id, kind: 'vocab_meaning' as const, role: 'review' as const, ...q };
    const retry = reshuffled(step, 's1r', rng);
    expect(retry.role).toBe('retry');
    expect(retry.options![retry.answer!]).toBe(q.options[q.answer]);
    expect([...retry.options!].sort()).toEqual([...q.options].sort());
  });
});
