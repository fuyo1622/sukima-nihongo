/**
 * 動詞・形容詞變化: works out inflected forms, and the wrong forms learners tend to make.
 *
 * Every form is a list of endings: the correct one first, then mistakes, most typical first (書く → 書いて,
 * not 書きて or 書って). Keeping both in one place means a wrong answer can be checked against the rule it
 * breaks. Forms that are also accepted (書かせられる beside 書かされる, 食べれる, せよ) are never offered as wrong.
 */
import { alignRuby } from '../content/text';
import type { FormRef, InflectForm, InflectionItem, InflectKind, InflectRule, InflectWord, Pos, WordClass } from '../content/types';

export interface Inflected {
  word: string;
  reading: string;
}

export const CLASS_LABEL: Record<WordClass, string> = {
  godan: '五段動詞',
  ichidan: '一段動詞',
  suru: '不規則動詞',
  kuru: '不規則動詞',
  'adj-i': 'い形容詞',
  'adj-na': 'な形容詞',
};

/** The three answers of the 動詞分類 exercise. */
export const VERB_GROUPS: readonly string[] = [CLASS_LABEL.godan, CLASS_LABEL.ichidan, CLASS_LABEL.suru];

/** Short names, for headings and links. */
const FORM_NAME: Record<InflectForm, string> = {
  group: '動詞分類',
  masu: 'ます形',
  tai: '〜たい',
  te: 'て形',
  ta: 'た形',
  nai: 'ない形',
  nakatta: '〜なかった',
  attr: '接名詞',
  adv: '修飾動詞',
  potential: '可能形',
  volitional: '意向形',
  ba: 'ば形',
  tara: 'たら形',
  imperative: '命令形',
  prohibitive: '禁止形',
  passive: '受身形',
  causative: '使役形',
  causativePassive: '使役受身形',
  sou: '〜そう',
  sa: '〜さ',
  zu: '〜ずに',
  chau: '〜ちゃう',
  toku: '〜とく',
  nakya: '〜なきゃ',
  stem: '中止形',
  zaru: '〜ざる',
  nu: '〜ぬ',
};

const ADJ_NAME: Partial<Record<InflectForm, string>> = { ta: '過去', nai: '否定', nakatta: '過去否定' };

export function formName({ kind, form }: { kind: InflectKind; form: InflectForm }): string {
  return (kind === 'adj' && ADJ_NAME[form]) || FORM_NAME[form];
}

/** What a question asks for. */
const VERB_FORM: Record<InflectForm, string> = {
  group: '動詞分類',
  masu: 'ます形',
  tai: '「想～」（〜たい）',
  te: 'て形',
  ta: 'た形',
  nai: 'ない形',
  nakatta: '過去否定（沒～）',
  attr: '修飾名詞',
  adv: '修飾動詞',
  potential: '可能形',
  volitional: '意向形',
  ba: 'ば形',
  tara: 'たら形',
  imperative: '命令形',
  prohibitive: '禁止形',
  passive: '受身形',
  causative: '使役形',
  causativePassive: '使役受身形',
  sou: '樣態（看起來～）',
  sa: '名詞化（〜さ）',
  zu: '〜ずに（不～就～）',
  chau: '〜てしまう的口語',
  toku: '〜ておく的口語',
  nakya: '〜なければ的口語',
  stem: '中止形',
  zaru: '〜ざる',
  nu: '文語否定（〜ぬ）',
};

/** The same for adjectives, without giving the ending away. */
const ADJ_FORM: Partial<Record<InflectForm, string>> = {
  te: '連接（又～又～）',
  ta: '過去',
  nai: '否定',
  nakatta: '過去否定',
  ba: '假設（〜ば／〜なら）',
};

export function formLabel(kind: InflectKind, form: InflectForm): string {
  return (kind === 'adj' && ADJ_FORM[form]) || VERB_FORM[form];
}

export function parseFormRef(ref: FormRef): { kind: InflectKind; form: InflectForm } {
  const [kind, form] = ref.split('.') as [InflectKind, InflectForm];
  return { kind, form };
}

export function kindOf(w: InflectWord): InflectKind {
  return w.cls === 'adj-i' || w.cls === 'adj-na' ? 'adj' : 'verb';
}

const CLASS_OF: Partial<Record<Pos, WordClass>> = {
  v5: 'godan',
  v1: 'ichidan',
  vs: 'suru',
  vz: 'suru',
  vk: 'kuru',
  'adj-i': 'adj-i',
  'adj-na': 'adj-na',
};

/** A vocabulary entry as a word to inflect (勉強 → 勉強する), or undefined for words that never change. */
export function inflectable(v: { word: string; reading: string; pos: Pos; meaning: string }): InflectWord | undefined {
  const cls = CLASS_OF[v.pos];
  if (!cls) return undefined;
  const suru = v.pos === 'vs' ? 'する' : '';
  return { word: v.word + suru, reading: v.reading + suru, cls, meaning: v.meaning };
}

// ---------------------------------------------------------------------------
// Endings: [correct, ...wrong]

/** The あ・い・え・お sounds of a 五段 verb's last kana. */
const ROW: Record<string, readonly [string, string, string, string]> = {
  う: ['わ', 'い', 'え', 'お'],
  く: ['か', 'き', 'け', 'こ'],
  ぐ: ['が', 'ぎ', 'げ', 'ご'],
  す: ['さ', 'し', 'せ', 'そ'],
  つ: ['た', 'ち', 'て', 'と'],
  ぬ: ['な', 'に', 'ね', 'の'],
  ぶ: ['ば', 'び', 'べ', 'ぼ'],
  む: ['ま', 'み', 'め', 'も'],
  る: ['ら', 'り', 'れ', 'ろ'],
};

const TE: Record<string, string> = {
  う: 'って', つ: 'って', る: 'って', む: 'んで', ぶ: 'んで', ぬ: 'んで', く: 'いて', ぐ: 'いで', す: 'して',
};

/** て → た, で → だ. */
const past = (te: string) => te.replace(/て$/, 'た').replace(/で$/, 'だ');
/** Swaps て and で: 飲んで → 飲んて. */
const swapVoice = (te: string) => te.replace(/[てで]$/, (c) => (c === 'て' ? 'で' : 'て'));
/** 〜てしまう → 〜ちゃう, 〜でしまう → 〜じゃう. */
const chau = (te: string) => te.replace(/て$/, 'ちゃう').replace(/で$/, 'じゃう');
/** 〜ておく → 〜とく, 〜でおく → 〜どく. */
const toku = (te: string) => te.replace(/て$/, 'とく').replace(/で$/, 'どく');

function godanTe(w: InflectWord, last: string, i: string): string[] {
  const te = /(行|い)く$/.test(w.word) && w.reading.endsWith('いく') ? 'って' : TE[last];
  const wrong = [
    ...(last === 'る' ? ['て'] : []), // 帰て, as if 帰る were 一段
    ...(last === 'う' ? ['いて', 'て'] : []), // 買いて, 買て
    ...(te === 'って' && last === 'く' ? ['いて'] : []), // 行いて
    `${i}て`, // 書きて
    swapVoice(te), // 飲んて, 泳いて
    ...(last === 'う' || last === 'つ' || last === 'る' ? ['んで', 'いて'] : ['って', 'んで', 'いて']),
    `${last}て`,
  ];
  // Not offered: っで never occurs, and 買うて is what people in western Japan say.
  return [te, ...wrong.filter((e) => e !== te && e !== 'っで' && e !== 'うて')];
}

function godan(w: InflectWord, form: InflectForm): string[] {
  const last = w.word.slice(-1);
  const row = ROW[last];
  if (!row) return [];
  const [a, , e, o] = row;
  // いらっしゃる, おっしゃる, なさる, くださる, ござる: り becomes い in ます and the imperative.
  const polite = /(しゃ|なさ|くださ|下さ|ござ)る$/.test(w.word);
  const i = polite ? 'い' : row[1];
  const te = godanTe(w, last, row[1]);
  switch (form) {
    case 'masu':
      return [`${i}ます`, ...(polite ? ['ります'] : []), `${last}ます`, 'ます', `${a}ます`];
    case 'tai':
      return [`${row[1]}たい`, `${last}たい`, `${a}たい`, 'たい', `${e}たい`];
    case 'te':
      return te;
    case 'ta':
      return te.map(past);
    case 'nai':
      return [`${a}ない`, ...(last === 'う' ? ['あない'] : []), `${row[1]}ない`, `${last}ない`, 'ない'];
    case 'nakatta':
      return [`${a}なかった`, `${row[1]}なかった`, `${a}ないだった`, `${last}なかった`, `${a}ないかった`];
    case 'potential':
      return [`${e}る`, `${row[1]}れる`, `${last}れる`, `${e}られる`];
    case 'volitional':
      return [`${o}う`, 'よう', `${a}よう`, `${e}よう`, `${last}おう`];
    case 'ba':
      return [`${e}ば`, `${last}ば`, `${row[1]}ば`, `${last}れば`];
    case 'tara':
      return te.map((t) => `${past(t)}ら`);
    case 'imperative':
      return [polite ? 'い' : e, `${row[1]}ろ`, `${last}ろ`, ...(last === 'る' ? ['ろ'] : [`${e}ろ`]), o];
    case 'prohibitive':
      return [`${last}な`, `${row[1]}な`, `${e}な`, `${last}ない`, ...(last === 'る' ? [] : [`${last}るな`])];
    case 'passive':
      return [`${a}れる`, ...(last === 'う' ? ['あれる'] : []), `${e}れる`, `${a}られる`, `${row[1]}れる`, `${a}せる`];
    case 'causative':
      return [`${a}せる`, ...(last === 'う' ? ['あせる'] : []), `${a}させる`, `${row[1]}せる`, `${e}せる`, `${a}れる`];
    case 'causativePassive':
      // 〜す verbs have no short form: 話させられる only.
      return last === 'す'
        ? ['させられる', 'さされる', 'しされる', 'させれる']
        : [`${a}される`, `${a}さられる`, `${a}せれる`, `${row[1]}される`, `${a}られる`];
    case 'zu':
      return [`${a}ずに`, `${row[1]}ずに`, `${last}ずに`, `${a}ないずに`, 'ずに'];
    case 'chau':
      return [chau(te[0]), chau(swapVoice(te[0])), `${row[1]}ちゃう`, `${last}ちゃう`, `${a}ちゃう`].filter(unique);
    case 'toku':
      return [toku(te[0]), toku(swapVoice(te[0])), `${row[1]}とく`, `${last}とく`, `${te[0]}とく`].filter(unique);
    case 'nakya':
      return [`${a}なきゃ`, `${row[1]}なきゃ`, `${a}ないきゃ`, `${last}なきゃ`];
    case 'stem':
      return [row[1], a, last, e];
    case 'zaru':
      return [`${a}ざる`, ...(last === 'う' ? ['あざる'] : []), `${row[1]}ざる`, `${last}ざる`, `${a}ないざる`];
    case 'nu':
      return [`${a}ぬ`, ...(last === 'う' ? ['あぬ'] : []), `${row[1]}ぬ`, `${last}ぬ`, 'ぬ'];
    default:
      return [];
  }
}

const unique = (x: string, i: number, all: string[]) => all.indexOf(x) === i;

/** After removing る. */
const ICHIDAN: Partial<Record<InflectForm, readonly string[]>> = {
  masu: ['ます', 'ります', 'るます', 'います'],
  tai: ['たい', 'りたい', 'るたい', 'らたい'],
  te: ['て', 'って', 'りて', 'るて', 'んで'],
  ta: ['た', 'った', 'りた', 'るた', 'んだ'],
  nai: ['ない', 'らない', 'るない', 'りない'],
  nakatta: ['なかった', 'らなかった', 'ないだった', 'るなかった', 'ないかった'],
  potential: ['られる', 'りれる', 'えられる', 'るれる'],
  volitional: ['よう', 'ろう', 'おう', 'りよう'],
  ba: ['れば', 'ば', 'るば', 'りば'],
  tara: ['たら', 'ったら', 'りたら', 'るたら'],
  imperative: ['ろ', 'れ', 'え', 'りろ'],
  prohibitive: ['るな', 'な', 'ろな', 'りな', 'るない'],
  passive: ['られる', 'される', 'りれる', 'らせる'],
  causative: ['させる', 'せる', 'らせる', 'りせる', 'られる'],
  causativePassive: ['させられる', 'さされる', 'せられる', 'らせられる'],
  zu: ['ずに', 'らずに', 'るずに', 'りずに'],
  chau: ['ちゃう', 'っちゃう', 'じゃう', 'りちゃう'],
  toku: ['とく', 'っとく', 'どく', 'りとく'],
  nakya: ['なきゃ', 'らなきゃ', 'ないきゃ', 'りなきゃ'],
  stem: ['', 'り', 'る', 'れ'],
  zaru: ['ざる', 'らざる', 'りざる', 'るざる'],
  nu: ['ぬ', 'らぬ', 'りぬ', 'るぬ'],
};

/** Replacing する. */
const SURU: Partial<Record<InflectForm, readonly string[]>> = {
  masu: ['します', 'すます', 'すります', 'するます', 'せます'],
  tai: ['したい', 'するたい', 'すたい', 'すりたい'],
  te: ['して', 'すて', 'すって', 'するて'],
  ta: ['した', 'すた', 'すった', 'するた'],
  nai: ['しない', 'すない', 'さない', 'するない'],
  nakatta: ['しなかった', 'すなかった', 'しないだった', 'さなかった', 'しないかった'],
  potential: ['できる', 'しられる', 'すれる', 'しれる'],
  volitional: ['しよう', 'すよう', 'しろう', 'せよう'],
  ba: ['すれば', 'しれば', 'するば', 'せば'],
  tara: ['したら', 'すたら', 'すったら', 'するたら'],
  imperative: ['しろ', 'すろ', 'すれ', 'しれ', 'せろ'],
  prohibitive: ['するな', 'しな', 'すれな', 'するない'],
  passive: ['される', 'しられる', 'すれる', 'しれる', 'させる'],
  causative: ['させる', 'しさせる', 'しせる', 'すらせる', 'される'],
  causativePassive: ['させられる', 'さされる', 'しさせられる', 'しされる'],
  zu: ['せずに', 'しずに', 'さずに', 'すずに'],
  chau: ['しちゃう', 'すちゃう', 'しじゃう', 'すっちゃう'],
  toku: ['しとく', 'すとく', 'しどく', 'すっとく'],
  nakya: ['しなきゃ', 'すなきゃ', 'しないきゃ', 'さなきゃ'],
  stem: ['し', 'す', 'せ', 'さ'],
  zaru: ['せざる', 'しざる', 'すざる', 'さざる'],
  nu: ['せぬ', 'しぬ', 'すぬ', 'さぬ'],
};

/** Replacing くる. The kanji never changes, so only the reading shows the difference: 来ない is こない. */
const KURU: Partial<Record<InflectForm, readonly string[]>> = {
  masu: ['きます', 'くます', 'くります', 'こます'],
  tai: ['きたい', 'こたい', 'くたい', 'くりたい'],
  te: ['きて', 'くて', 'こて', 'くって'],
  ta: ['きた', 'くた', 'こた', 'くった'],
  nai: ['こない', 'きない', 'くない', 'くらない'],
  nakatta: ['こなかった', 'きなかった', 'くなかった', 'こないだった'],
  potential: ['こられる', 'きられる', 'くられる', 'くれる'],
  volitional: ['こよう', 'きよう', 'くよう', 'くろう'],
  ba: ['くれば', 'きれば', 'くるば', 'こらば'],
  tara: ['きたら', 'くたら', 'こたら', 'くったら'],
  imperative: ['こい', 'きろ', 'くろ', 'くれ'],
  prohibitive: ['くるな', 'きな', 'こな', 'くな'],
  passive: ['こられる', 'きられる', 'くられる', 'こされる'],
  causative: ['こさせる', 'きさせる', 'くさせる', 'こせる'],
  causativePassive: ['こさせられる', 'きさせられる', 'くさせられる', 'こさされる'],
  zu: ['こずに', 'きずに', 'くずに', 'くらずに'],
  chau: ['きちゃう', 'くちゃう', 'こちゃう', 'くっちゃう'],
  toku: ['きとく', 'くとく', 'ことく', 'くっとく'],
  nakya: ['こなきゃ', 'きなきゃ', 'くなきゃ', 'こないきゃ'],
  stem: ['き', 'く', 'こ', 'け'],
  zaru: ['こざる', 'きざる', 'くざる', 'くらざる'],
  nu: ['こぬ', 'きぬ', 'くぬ', 'くらぬ'],
};

/** After removing い. */
const ADJ_I: Partial<Record<InflectForm, readonly string[]>> = {
  te: ['くて', 'いで', 'いて', 'で'],
  ta: ['かった', 'いだった', 'いでした', 'くた'],
  nai: ['くない', 'いじゃない', 'いくない', 'じゃない'],
  nakatta: ['くなかった', 'いじゃなかった', 'くないだった', 'いなかった'],
  attr: ['い', 'いの', 'いな', 'な'],
  adv: ['く', 'いに', 'いく', 'に'],
  ba: ['ければ', 'いければ', 'くれば', 'いれば'],
  tara: ['かったら', 'いだったら', 'いたら', 'くたら'],
  sou: ['そう', 'いそう', 'くそう', 'なそう'],
  sa: ['さ', 'くさ', 'いみ', 'けさ'],
};

/** いい and compounds like かっこいい, but not words that just end in いい (かわいい). */
const II_WORD = /^(いい|良い|好い)$|(かっこ|カッコ|格好|気持ち)(いい|良い)$/;

/** Replacing いい, whose forms all come from よい. */
const II: Partial<Record<InflectForm, readonly string[]>> = {
  te: ['よくて', 'いくて', 'いいくて', 'いいで'],
  ta: ['よかった', 'いかった', 'いいかった', 'いいだった'],
  nai: ['よくない', 'いくない', 'いいくない', 'よいくない'],
  nakatta: ['よくなかった', 'いくなかった', 'いいくなかった', 'いいなかった'],
  attr: ['いい', 'いいの', 'いいな', 'いな'],
  adv: ['よく', 'いく', 'いいく', 'いいに'],
  ba: ['よければ', 'いければ', 'いいければ', 'よくれば'],
  tara: ['よかったら', 'いかったら', 'いいかったら', 'いいだったら'],
  sou: ['よさそう', 'いそう', 'よそう', 'いさそう'],
  sa: ['よさ', 'いさ', 'よくさ', 'いくさ'],
};

const ADJ_NA: Partial<Record<InflectForm, readonly string[]>> = {
  te: ['で', 'くて', 'なで', 'て'],
  ta: ['だった', 'かった', 'なだった', 'いだった'],
  nai: ['じゃない', 'くない', 'なじゃない', 'いない'],
  nakatta: ['じゃなかった', 'くなかった', 'じゃないだった', 'なじゃなかった'],
  attr: ['な', 'の', 'い', 'だ'],
  adv: ['に', 'く', 'なに', 'いに'],
  ba: ['なら', 'ければ', 'だば', 'くれば'],
  tara: ['だったら', 'かったら', 'なだったら', 'くたら'],
  sou: ['そう', 'なそう', 'だそう', 'くそう'],
  sa: ['さ', 'なさ', 'くさ', 'けさ'],
};

/** きれい and 嫌い look like い形容詞: きれくない is the classic mistake. */
const NA_AS_I: ReadonlySet<InflectForm> = new Set<InflectForm>(['te', 'ta', 'nai', 'nakatta', 'adv', 'ba', 'tara']);

/** All candidates for a form, the correct one first. Empty when the word does not have the form. */
function forms(w: InflectWord, form: InflectForm): Inflected[] {
  const cut = (n: number, endings: readonly string[] = []): Inflected[] => {
    const word = n ? w.word.slice(0, -n) : w.word;
    const reading = n ? w.reading.slice(0, -n) : w.reading;
    return endings.map((e) => ({ word: word + e, reading: reading + e }));
  };
  switch (w.cls) {
    case 'godan':
      // ある has no あらない: its negative is just ない.
      if ((w.word === 'ある' || w.word === '有る') && (form === 'nai' || form === 'nakatta')) {
        const end = form === 'nai' ? 'ない' : 'なかった';
        return [end, `あら${end}`, `あり${end}`, `ある${end}`].map((s) => ({ word: s, reading: s }));
      }
      return cut(1, godan(w, form));
    case 'ichidan':
      return cut(1, ICHIDAN[form]);
    case 'suru':
      return cut(2, SURU[form]);
    case 'kuru': {
      const word = w.word.slice(0, -2);
      const reading = w.reading.slice(0, -2);
      const kanji = w.word.endsWith('来る');
      return (KURU[form] ?? []).map((e) => ({ word: word + (kanji ? `来${e.slice(1)}` : e), reading: reading + e }));
    }
    case 'adj-i':
      return II_WORD.test(w.word) && w.reading.endsWith('いい') ? cut(2, II[form]) : cut(1, ADJ_I[form]);
    case 'adj-na': {
      const [right, ...wrong] = cut(0, ADJ_NA[form]);
      if (!right) return [];
      const asI = w.word.endsWith('い') && NA_AS_I.has(form) ? cut(1, ADJ_I[form]).slice(0, 1) : [];
      return [right, ...asI, ...wrong];
    }
  }
}

/** The word in the given form, e.g. 書く + te → 書いて. */
export function inflect(w: InflectWord, form: InflectForm): Inflected | undefined {
  return forms(w, form)[0];
}

/** Wrong versions of the form, most typical mistakes first. */
export function wrongForms(w: InflectWord, form: InflectForm): Inflected[] {
  const [right, ...wrong] = forms(w, form);
  const seen = new Set(right && [right.reading]);
  return wrong.filter((f) => !seen.has(f.reading) && !!seen.add(f.reading));
}

/** The line of the rule table that covers a word, or undefined when none is about its ending. */
export function ruleFor(item: InflectionItem, w: InflectWord): InflectRule | undefined {
  const exact = item.rules.find((r) => r.words.some((x) => x.word === w.word));
  if (exact) return exact;
  const sameClass = item.rules.filter((r) => r.words.some((x) => x.cls === w.cls));
  if (w.cls !== 'godan') return sameClass[0];
  // 五段 rules differ by the last kana; a single rule covers them all.
  const last = w.word.slice(-1);
  return (
    sameClass.find((r) => r.words.some((x) => x.cls === 'godan' && x.word.endsWith(last))) ??
    (sameClass.length === 1 || item.form === 'group' ? sameClass[0] : undefined)
  );
}

/** What changed at the end of a word, for one no rule in the lesson covers: 泳ぐ → 泳げる gives 「ぐ → げる」. */
export function endingChange(w: InflectWord, form: InflectForm): string | undefined {
  const result = inflect(w, form);
  if (!result) return undefined;
  const from = [...w.word];
  const to = [...result.word];
  let same = 0;
  while (same < from.length - 1 && from[same] === to[same]) same++;
  return `${from.slice(same).join('')} → ${to.slice(same).join('')}`;
}

/**
 * How an answer option is written: normally with its kanji, but in kana for 来る, where the kanji hides
 * the only thing that changes (来ない is こない, not きない).
 */
export function optionText(w: InflectWord, f: Inflected): string {
  return w.cls === 'kuru' ? f.reading : f.word;
}

/** An inflected word in ruby notation: 書いて → `{書|か}いて`. */
export function inflectedRuby(f: Inflected): string {
  return alignRuby(f.word, f.reading);
}
