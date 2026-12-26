/**
 * Everything the app can say. A recorded clip is found by how the text is written with its readings
 * (`{橋|はし}`), because the kana alone don't say which はし is meant, and the two have different pitch.
 */
import { alignRuby, kunPlain, rubyBase, toHiragana } from '../content/text';
import { BLANK, type GrammarQuiz, type InflectForm, type InflectQuiz, type InflectWord, type Item } from '../content/types';

import { inflectQuiz, inflectWord, type Step } from './exercises';
import { inflect, inflectedRuby } from './inflect';

export interface Spoken {
  /** The text in ruby notation, which names its clip. */
  ruby: string;
  /**
   * What the phone's own voice is given when there is no clip: words as kana, so it can't misread the
   * kanji; sentences with their kanji, so the particles sound natural.
   */
  text: string;
}

export function spokenWord(word: string, reading: string): Spoken {
  return { ruby: alignRuby(word, reading), text: reading };
}

/** A kana on its own; ア sounds like あ, so both share a clip. */
export function spokenKana(kana: string): Spoken {
  return { ruby: toHiragana(kana), text: kana };
}

/** A bare reading, as in 音讀／訓讀 questions: ガク, まなぶ. */
export function spokenReading(reading: string): Spoken {
  return { ruby: toHiragana(reading), text: reading };
}

/** A sentence in ruby notation. */
export function spokenSentence(ja: string): Spoken {
  return { ruby: ja, text: rubyBase(ja) };
}

/** A fill-in-the-blank sentence with its answer in place. */
export function spokenQuiz(quiz: Pick<GrammarQuiz, 'ja' | 'answer'>): Spoken {
  return spokenSentence(quiz.ja.replace(BLANK, quiz.answer));
}

/** The same for an inflection question, whose answer can be written with its reading: 行って → {行|い}って. */
export function spokenInflectQuiz(quiz: InflectQuiz, form: InflectForm): Spoken {
  const result = inflect(quiz.word, form);
  return spokenQuiz(result?.word === quiz.answer ? { ja: quiz.ja, answer: inflectedRuby(result) } : quiz);
}

/** What to say for an item as a whole. */
export function speechFor(item: Item): Spoken {
  switch (item.type) {
    case 'kana':
      return spokenKana(item.kana);
    case 'vocab':
    case 'trap':
      return spokenWord(item.word, item.reading);
    case 'kanji': {
      const word = item.words[0];
      if (word) return spokenWord(word.word, word.reading);
      return spokenReading(item.on[0] ?? kunPlain(item.kun[0] ?? item.kanji));
    }
    case 'grammar':
      return spokenSentence(item.examples[0]?.ja ?? item.pattern);
    case 'inflection':
      return spokenSentence(item.examples[0]?.ja ?? '');
  }
}

/** What to pronounce once a question is answered. */
export function answerSpeech(step: Step, item: Item): Spoken {
  if (item.type === 'grammar') {
    const quiz = item.quizzes[typeof step.variant === 'number' ? step.variant : 0];
    return quiz ? spokenQuiz(quiz) : speechFor(item);
  }
  if (item.type === 'inflection') {
    if (step.kind === 'inflect_cloze') return spokenInflectQuiz(inflectQuiz(item, step.variant), item.form);
    const word = inflectWord(item, step.kind, step.variant);
    const result = inflect(word, item.form) ?? word;
    return spokenWord(result.word, result.reading);
  }
  if (step.kind === 'kanji_reading' && step.options && step.answer !== undefined) {
    return spokenReading(step.options[step.answer]);
  }
  return speechFor(item);
}

/** Everything an item's cards and questions can say, for recording clips and for fetching them in advance. */
export function allSpeech(item: Item): Spoken[] {
  const out: Spoken[] = [speechFor(item)];
  const word = (w: { word: string; reading: string }) => out.push(spokenWord(w.word, w.reading));
  switch (item.type) {
    case 'kana':
      break;
    case 'vocab':
    case 'trap':
      if (item.example) out.push(spokenSentence(item.example.ja));
      break;
    case 'kanji':
      item.words.forEach(word);
      // The answer to 音讀／訓讀 questions is spoken as well.
      for (const reading of [...item.on, ...item.kun.map(kunPlain)]) out.push(spokenReading(reading));
      break;
    case 'grammar':
      for (const example of item.examples) out.push(spokenSentence(example.ja));
      for (const quiz of item.quizzes) out.push(spokenQuiz(quiz));
      break;
    case 'inflection': {
      const inflected = (w: InflectWord) => {
        if (item.form === 'group') word(w);
        const result = inflect(w, item.form);
        if (result) word(result);
      };
      item.rules.forEach((rule) => rule.words.forEach(inflected));
      item.words.forEach(inflected);
      for (const example of item.examples) out.push(spokenSentence(example.ja));
      for (const quiz of item.quizzes) {
        out.push(spokenInflectQuiz(quiz, item.form));
        inflected(quiz.word);
      }
    }
  }
  const seen = new Set<string>();
  return out.filter((s) => s.text && !seen.has(s.ruby) && !!seen.add(s.ruby));
}

const KEY_LENGTH = 8;

/** The name of a clip: a 41-bit hash of its ruby text in base 36, so file names stay short and plain. */
export function clipKey(ruby: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < ruby.length; i++) {
    const ch = ruby.charCodeAt(i);
    a = Math.imul(a ^ ch, 2654435761);
    b = Math.imul(b ^ ch, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  const hash = 4294967296 * (2097151 & b) + (a >>> 0);
  return (hash % 36 ** KEY_LENGTH).toString(36).padStart(KEY_LENGTH, '0');
}
