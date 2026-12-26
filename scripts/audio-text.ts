/** Reading checks and sound processing for scripts/build-audio.ts, kept apart so they can be tested. */
import { hasKanji, isKana, parseRuby, toKatakana } from '../src/content/text';

const E_ROW = /[エケセテネヘメレゲゼデベペェ]/;
const O_ROW = /[オコソトノホモヨロゴゾドボポョォ]/;
const VOWEL: [RegExp, string][] = [
  [/[アカサタナハマヤラワガザダバパャァ]/, 'ア'],
  [/[イキシチニヒミリギジビピィ]/, 'イ'],
  [/[ウクスツヌフムユルグズブプュゥヴ]/, 'ウ'],
  [E_ROW, 'エ'],
  [O_ROW, 'オ'],
];

/**
 * Kana as it sounds, so that two spellings of one sound compare equal: がくせい = ガクセエ, きょう = キョー,
 * づ = ズ, を = オ, いう = ユウ. Anything that isn't kana is dropped, except the unknown marker `*`.
 */
export function sounds(kana: string): string {
  const plain = toKatakana(kana)
    .replace(/[^ァ-ヺー*]/g, '')
    .replace(/ヂ/g, 'ジ')
    .replace(/ヅ/g, 'ズ')
    .replace(/ヲ/g, 'オ')
    .replace(/イウ/g, 'ユウ');
  const vowelOf = (ch: string) => VOWEL.find(([row]) => row.test(ch))?.[1] ?? '';
  let out = '';
  for (const ch of plain) {
    const last = out.slice(-1);
    if (ch === 'ー') out += vowelOf(last);
    // なぁ, ねぇ: a small vowel that only draws out the sound before it (but ファ, ティ change it).
    else if (/[ァィゥェォ]/.test(ch) && vowelOf(ch) === vowelOf(last)) out += vowelOf(ch);
    else if (ch === 'ウ' && O_ROW.test(last)) out += 'オ';
    else if (ch === 'イ' && E_ROW.test(last)) out += 'エ';
    else out += ch;
  }
  return out;
}

/**
 * What a text should sound like, as a pattern for `sounds()` of what the engine is about to say. は and へ
 * are the particles ワ and エ right after a word with a reading (彼は, 日本には, 家へ); elsewhere between plain
 * kana they can be either, and at the very start of a text they never are. Kanji without a reading can be
 * anything.
 */
export function expectedSounds(ruby: string): RegExp {
  let kana = '';
  const heardAs = new Map<number, string>();
  parseRuby(ruby).forEach((part, i, all) => {
    const afterWord = !part.ruby && !!all[i - 1]?.ruby;
    const particle = afterWord ? /^(?:に|で|と|から|まで|より)?[はへ]/.exec(part.text)?.[0].length : undefined;
    [...(part.ruby ?? part.text)].forEach((ch, at) => {
      if (isKana(ch) || ch === 'ー') {
        if (!part.ruby && (ch === 'は' || ch === 'へ') && kana) {
          const [asWord, asParticle] = ch === 'は' ? ['ハ', 'ワ'] : ['ヘ', 'エ'];
          heardAs.set(kana.length, at + 1 === particle ? asParticle : `[${asWord}${asParticle}]`);
        }
        kana += ch;
      } else if (hasKanji(ch) || /[0-9０-９A-Za-zＡ-Ｚａ-ｚ]/.test(ch)) kana += '*';
    });
  });
  // sounds() keeps one character per character, so positions still match.
  const pattern = [...sounds(kana)].map((ch, i) => (ch === '*' ? '.+' : (heardAs.get(i) ?? ch)));
  return new RegExp(`^${pattern.join('')}$`);
}

/** How far two sound strings are apart (Levenshtein), to tell which rewrite brings the engine closer. */
export function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

const FRAME = 0.01; // seconds
const LEVEL = 0.1; // loudness every clip is brought to (RMS while speaking, about −20 dB)
const PEAK = 0.84; // −1.5 dB, so the MP3 encoder has room

/**
 * Cuts the silence around the speech (it would sound like a delay after tapping), brings every clip to the
 * same loudness, and fades the ends so the cuts don't click.
 */
export function polish(samples: Int16Array, rate: number): Int16Array {
  const size = Math.round(rate * FRAME);
  const levels: number[] = [];
  for (let at = 0; at + size <= samples.length; at += size) {
    let sum = 0;
    for (let i = at; i < at + size; i++) sum += (samples[i] / 32768) ** 2;
    levels.push(Math.sqrt(sum / size));
  }
  const loudest = Math.max(0, ...levels);
  if (loudest < 0.005) return new Int16Array(0);
  const first = levels.findIndex((l) => l > loudest * 0.02);
  const last = levels.length - 1 - [...levels].reverse().findIndex((l) => l > loudest * 0.02);
  const from = Math.max(0, first - 3) * size;
  const to = Math.min(samples.length, (last + 9) * size);

  const speaking = levels.filter((l) => l > loudest * 0.15);
  const rms = Math.sqrt(speaking.reduce((sum, l) => sum + l * l, 0) / speaking.length);
  let peak = 0;
  for (let i = from; i < to; i++) peak = Math.max(peak, Math.abs(samples[i]) / 32768);
  const gain = Math.min(LEVEL / rms, PEAK / peak);

  const out = new Int16Array(to - from);
  const fade = Math.round(rate * 0.012);
  for (let i = 0; i < out.length; i++) {
    const edge = Math.min(1, i / fade, (out.length - 1 - i) / fade);
    out[i] = Math.round(samples[from + i] * gain * edge);
  }
  return out;
}
