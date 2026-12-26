import { ALL_ITEMS } from '../../content';
import { rubyReading } from '../../content/text';
import type { Item, ItemType } from '../../content/types';
import { checkKind, makeStep, reviewKind } from '../exercises';
import { mulberry32 } from '../random';
import { allSpeech, answerSpeech, clipKey, speechFor, spokenKana, spokenWord } from '../spoken';

const texts = [...new Set(ALL_ITEMS.flatMap((item) => allSpeech(item).map((s) => s.ruby)))];

describe('spoken text', () => {
  it('tells homophones apart, which kana alone cannot', () => {
    const bridge = spokenWord('橋', 'はし');
    const chopsticks = spokenWord('箸', 'はし');
    expect(bridge.text).toBe(chopsticks.text);
    expect(clipKey(bridge.ruby)).not.toBe(clipKey(chopsticks.ruby));
  });

  it('shares one clip between hiragana and katakana', () => {
    expect(spokenKana('ア').ruby).toBe(spokenKana('あ').ruby);
  });

  it('gives every text its own clip name', () => {
    expect(texts.length).toBeGreaterThan(8000);
    expect(new Set(texts.map(clipKey)).size).toBe(texts.length);
    for (const ruby of texts) expect(clipKey(ruby)).toMatch(/^[0-9a-z]{8}$/);
  });

  it('reads single words without leftover kanji or markup', () => {
    for (const item of ALL_ITEMS) {
      if (item.type === 'vocab' || item.type === 'kanji') expect(rubyReading(speechFor(item).ruby)).toMatch(/^[ぁ-ヿー・]+$/);
    }
  });

  // A question must never say something that was not recorded.
  it('lists everything that questions and answers say', () => {
    const rng = mulberry32(7);
    const byType = new Map<ItemType, Item[]>();
    for (const item of ALL_ITEMS) byType.set(item.type, [...(byType.get(item.type) ?? []), item]);
    for (const items of byType.values()) {
      for (let i = 0; i < items.length; i += Math.ceil(items.length / 60)) {
        const known = new Set(allSpeech(items[i]).map((s) => s.ruby));
        expect(known).toContain(speechFor(items[i]).ruby);
        for (let reps = 0; reps < 12; reps++) {
          const kind = reps ? reviewKind(items[i], reps, true) : checkKind(items[i], true, rng);
          const step = makeStep(items[i], kind, 'review', 's', rng, reps);
          expect(known).toContain(answerSpeech(step, items[i]).ruby);
        }
      }
    }
  });
});
