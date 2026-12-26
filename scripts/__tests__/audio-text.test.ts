import { distance, expectedSounds, polish, sounds } from '../audio-text';

describe('sounds', () => {
  it.each([
    ['がくせい', 'ガクセエ'],
    ['きょう', 'キョオ'],
    ['コーヒー', 'コオヒイ'],
    ['つづき', 'ツズキ'],
    ['なぁ', 'ナア'],
    ['ファン', 'ファン'],
    ['パーティー', 'パアティイ'],
  ])('%s sounds like %s', (kana, heard) => {
    expect(sounds(kana)).toBe(heard);
  });
});

describe('expectedSounds', () => {
  const says = (ruby: string, heard: string) => expectedSounds(ruby).test(sounds(heard));

  it('catches a kanji read another way', () => {
    expect(says('{来|く}る', 'クル')).toBe(true);
    expect(says('{来|く}る', 'キタル')).toBe(false);
  });

  it('knows the particles は and へ after a word', () => {
    expect(says('{彼|かれ}は{家|いえ}へ{帰|かえ}る', 'カレワイエエカエル')).toBe(true);
    expect(says('{彼|かれ}は{家|いえ}へ{帰|かえ}る', 'カレハイエエカエル')).toBe(false);
    expect(says('{日本|にほん}には', 'ニホンニワ')).toBe(true);
  });

  it('leaves は and へ inside a reading alone, and at the start of a text', () => {
    expect(says('{母|はは}', 'ハハ')).toBe(true);
    expect(says('{母|はは}', 'ハワ')).toBe(false);
    expect(says('は', 'ワ')).toBe(false);
    expect(says('へ', 'ヘ')).toBe(true);
  });

  it('accepts anything for kanji without a reading', () => {
    expect(says('ちょっと待ってください。', 'チョットマッテクダサイ')).toBe(true);
    expect(says('ちょっと待ってください。', 'チョトマッテクダサイ')).toBe(false);
  });
});

it('distance counts changed sounds', () => {
  expect(distance('クル', 'クル')).toBe(0);
  expect(distance('キタル', 'クル')).toBe(2);
});

describe('polish', () => {
  const rate = 24000;
  /** Silence, a tone, silence. */
  const tone = (before: number, length: number, after: number, height: number) =>
    Int16Array.from({ length: Math.round((before + length + after) * rate) }, (_, i) => {
      const t = i / rate - before;
      return t >= 0 && t < length ? Math.round(Math.sin(t * 2 * Math.PI * 220) * height * 32767) : 0;
    });
  const rms = (s: Int16Array) => Math.sqrt(s.reduce((sum, v) => sum + (v / 32768) ** 2, 0) / s.length);

  it('cuts the silence around the speech', () => {
    const out = polish(tone(0.5, 0.4, 0.6, 0.5), rate);
    expect(out.length / rate).toBeGreaterThan(0.42);
    expect(out.length / rate).toBeLessThan(0.55);
  });

  it('brings loud and quiet clips to the same loudness', () => {
    const loud = rms(polish(tone(0.2, 1, 0.2, 0.9), rate));
    const quiet = rms(polish(tone(0.2, 1, 0.2, 0.05), rate));
    expect(quiet / loud).toBeCloseTo(1, 1);
  });

  it('starts and ends at silence, and gives nothing for nothing', () => {
    const out = polish(tone(0, 0.5, 0, 0.5), rate);
    expect(Math.abs(out[0])).toBe(0);
    expect(Math.abs(out[out.length - 1])).toBe(0);
    expect(polish(new Int16Array(rate), rate)).toHaveLength(0);
  });
});
