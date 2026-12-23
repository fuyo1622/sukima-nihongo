import { getItem, INFLECTION_ITEMS } from '../../content';
import type { InflectForm, InflectionItem, InflectWord, WordClass } from '../../content/types';
import { endingChange, inflect, inflectable, inflectedRuby, optionText, ruleFor, wrongForms } from '../inflect';

const w = (word: string, reading: string, cls: WordClass): InflectWord => ({ word, reading, cls, meaning: '' });

const KAKU = w('書く', 'かく', 'godan');
const KAERU = w('帰る', 'かえる', 'godan');
const TABERU = w('食べる', 'たべる', 'ichidan');
const SURU = w('する', 'する', 'suru');
const KURU = w('来る', 'くる', 'kuru');
const TAKAI = w('高い', 'たかい', 'adj-i');
const II = w('いい', 'いい', 'adj-i');
const SHIZUKA = w('静か', 'しずか', 'adj-na');
const KIREI = w('きれい', 'きれい', 'adj-na');

const reading = (word: InflectWord, form: InflectForm) => inflect(word, form)?.reading;

describe('inflect', () => {
  // Every row was written out by hand from the standard tables, not from the code.
  const VERB_TABLE: [InflectForm, string, string, string, string, string][] = [
    // form, 書く, 帰る, 食べる, する, 来る
    ['masu', 'かきます', 'かえります', 'たべます', 'します', 'きます'],
    ['tai', 'かきたい', 'かえりたい', 'たべたい', 'したい', 'きたい'],
    ['te', 'かいて', 'かえって', 'たべて', 'して', 'きて'],
    ['ta', 'かいた', 'かえった', 'たべた', 'した', 'きた'],
    ['nai', 'かかない', 'かえらない', 'たべない', 'しない', 'こない'],
    ['nakatta', 'かかなかった', 'かえらなかった', 'たべなかった', 'しなかった', 'こなかった'],
    ['potential', 'かける', 'かえれる', 'たべられる', 'できる', 'こられる'],
    ['volitional', 'かこう', 'かえろう', 'たべよう', 'しよう', 'こよう'],
    ['ba', 'かけば', 'かえれば', 'たべれば', 'すれば', 'くれば'],
    ['tara', 'かいたら', 'かえったら', 'たべたら', 'したら', 'きたら'],
    ['imperative', 'かけ', 'かえれ', 'たべろ', 'しろ', 'こい'],
    ['prohibitive', 'かくな', 'かえるな', 'たべるな', 'するな', 'くるな'],
    ['passive', 'かかれる', 'かえられる', 'たべられる', 'される', 'こられる'],
    ['causative', 'かかせる', 'かえらせる', 'たべさせる', 'させる', 'こさせる'],
    ['causativePassive', 'かかされる', 'かえらされる', 'たべさせられる', 'させられる', 'こさせられる'],
    ['zu', 'かかずに', 'かえらずに', 'たべずに', 'せずに', 'こずに'],
    ['chau', 'かいちゃう', 'かえっちゃう', 'たべちゃう', 'しちゃう', 'きちゃう'],
    ['toku', 'かいとく', 'かえっとく', 'たべとく', 'しとく', 'きとく'],
    ['nakya', 'かかなきゃ', 'かえらなきゃ', 'たべなきゃ', 'しなきゃ', 'こなきゃ'],
    ['stem', 'かき', 'かえり', 'たべ', 'し', 'き'],
    ['zaru', 'かかざる', 'かえらざる', 'たべざる', 'せざる', 'こざる'],
    ['nu', 'かかぬ', 'かえらぬ', 'たべぬ', 'せぬ', 'こぬ'],
  ];

  it.each(VERB_TABLE)('makes the %s form of each verb type', (form, kaku, kaeru, taberu, suru, kuru) => {
    expect([KAKU, KAERU, TABERU, SURU, KURU].map((v) => reading(v, form))).toEqual([kaku, kaeru, taberu, suru, kuru]);
  });

  const ADJ_TABLE: [InflectForm, string, string, string][] = [
    // form, 高い, いい, 静か
    ['nai', 'たかくない', 'よくない', 'しずかじゃない'],
    ['ta', 'たかかった', 'よかった', 'しずかだった'],
    ['nakatta', 'たかくなかった', 'よくなかった', 'しずかじゃなかった'],
    ['te', 'たかくて', 'よくて', 'しずかで'],
    ['adv', 'たかく', 'よく', 'しずかに'],
    ['attr', 'たかい', 'いい', 'しずかな'],
    ['ba', 'たかければ', 'よければ', 'しずかなら'],
    ['tara', 'たかかったら', 'よかったら', 'しずかだったら'],
    ['sou', 'たかそう', 'よさそう', 'しずかそう'],
    ['sa', 'たかさ', 'よさ', 'しずかさ'],
  ];

  it.each(ADJ_TABLE)('makes the %s form of each adjective type', (form, takai, ii, shizuka) => {
    expect([TAKAI, II, SHIZUKA].map((a) => reading(a, form))).toEqual([takai, ii, shizuka]);
  });

  it('makes the て形 of every 五段 ending', () => {
    const verbs: [string, string, string][] = [
      ['買う', 'かう', 'かって'], ['待つ', 'まつ', 'まって'], ['作る', 'つくる', 'つくって'],
      ['飲む', 'のむ', 'のんで'], ['呼ぶ', 'よぶ', 'よんで'], ['死ぬ', 'しぬ', 'しんで'],
      ['書く', 'かく', 'かいて'], ['泳ぐ', 'およぐ', 'およいで'], ['話す', 'はなす', 'はなして'],
      ['行く', 'いく', 'いって'],
    ];
    for (const [word, kana, te] of verbs) {
      const verb = w(word, kana, 'godan');
      expect(reading(verb, 'te')).toBe(te);
      expect(reading(verb, 'ta')).toBe(te.replace(/て$/, 'た').replace(/で$/, 'だ'));
    }
    expect(inflect(w('飲む', 'のむ', 'godan'), 'chau')?.word).toBe('飲んじゃう');
    expect(inflect(w('読む', 'よむ', 'godan'), 'toku')?.word).toBe('読んどく');
  });

  it('knows the exceptions', () => {
    expect(inflect(w('買う', 'かう', 'godan'), 'nai')?.word).toBe('買わない');
    expect(inflect(w('ある', 'ある', 'godan'), 'nai')?.word).toBe('ない');
    expect(inflect(w('ある', 'ある', 'godan'), 'nakatta')?.word).toBe('なかった');
    expect(inflect(w('ある', 'ある', 'godan'), 'te')?.word).toBe('あって');
    expect(inflect(w('話す', 'はなす', 'godan'), 'causativePassive')?.word).toBe('話させられる');
    expect(inflect(w('いらっしゃる', 'いらっしゃる', 'godan'), 'masu')?.word).toBe('いらっしゃいます');
    expect(inflect(w('くださる', 'くださる', 'godan'), 'imperative')?.word).toBe('ください');
    expect(inflect(w('なさる', 'なさる', 'godan'), 'te')?.word).toBe('なさって');
    expect(inflect(w('勉強する', 'べんきょうする', 'suru'), 'potential')?.word).toBe('勉強できる');
    expect(inflect(w('かわいい', 'かわいい', 'adj-i'), 'nai')?.word).toBe('かわいくない');
    expect(inflect(w('かっこいい', 'かっこいい', 'adj-i'), 'ta')?.word).toBe('かっこよかった');
  });

  it('keeps the kanji of 来る and moves the reading', () => {
    expect(inflect(KURU, 'nai')).toEqual({ word: '来ない', reading: 'こない' });
    expect(inflectedRuby(inflect(KURU, 'nai')!)).toBe('{来|こ}ない');
    expect(optionText(KURU, inflect(KURU, 'nai')!)).toBe('こない');
    expect(optionText(KAKU, inflect(KAKU, 'nai')!)).toBe('書かない');
  });

  it('returns nothing for a form the word does not have', () => {
    expect(inflect(TAKAI, 'potential')).toBeUndefined();
    expect(inflect(KAKU, 'attr')).toBeUndefined();
    expect(wrongForms(TAKAI, 'potential')).toEqual([]);
  });

  it('turns vocabulary into words to inflect', () => {
    const base = { reading: 'べんきょう', meaning: '讀書' };
    expect(inflectable({ ...base, word: '勉強', pos: 'vs' })).toMatchObject({ word: '勉強する', reading: 'べんきょうする', cls: 'suru' });
    expect(inflectable({ ...base, word: '学生', pos: 'n' })).toBeUndefined();
  });
});

describe('wrongForms', () => {
  it('starts with the mistakes learners make', () => {
    const wrong = (v: InflectWord, form: InflectForm) => wrongForms(v, form).map((f) => f.word);
    expect(wrong(KAERU, 'te')[0]).toBe('帰て'); // taking 帰る for a 一段 verb
    expect(wrong(w('行く', 'いく', 'godan'), 'te')[0]).toBe('行いて');
    expect(wrong(w('買う', 'かう', 'godan'), 'nai')[0]).toBe('買あない');
    expect(wrong(KIREI, 'nai')[0]).toBe('きれくない');
    expect(wrong(II, 'nai')[0]).toBe('いくない');
    expect(wrong(SURU, 'zu')[0]).toBe('しずに');
  });

  it('never offers another accepted form as a mistake', () => {
    const wrong = (v: InflectWord, form: InflectForm) => wrongForms(v, form).map((f) => f.word);
    expect(wrong(KAKU, 'causativePassive')).not.toContain('書かせられる');
    expect(wrong(TABERU, 'potential')).not.toContain('食べれる');
    expect(wrong(TABERU, 'imperative')).not.toContain('食べよ');
    expect(wrong(SURU, 'imperative')).not.toContain('せよ');
    expect(wrong(SHIZUKA, 'nai')).not.toContain('静かではない');
    expect(wrong(w('買う', 'かう', 'godan'), 'te')).not.toContain('買うて');
  });
});

describe('ruleFor', () => {
  const lesson = (id: string) => getItem(`i:${id}`) as InflectionItem;
  const rule = (id: string, word: string) => {
    const item = lesson(id);
    return ruleFor(item, [...item.words, ...item.quizzes.map((q) => q.word)].find((x) => x.word === word)!)?.text;
  };

  it('finds the line about the word\'s own ending', () => {
    expect(rule('n5-te-ite', '聞く')).toBe('く → いて');
    expect(rule('n5-te-ite', '行く')).toBe('例外：行く → 行って');
    expect(rule('n5-nai-godan', 'ある')).toBe('例外：ある → ない');
    expect(rule('n5-groups', '切る')).toBe('五段的例外：長得像一段');
    expect(rule('n5-groups', '乗る')).toMatch(/^五段：/);
    expect(rule('n5-adj-i-ta', 'いい')).toBe('いい → よかった');
    expect(rule('n4-ba-verb', '急ぐ')).toMatch(/^五段/);
  });

  it('says nothing rather than show a rule for another ending', () => {
    expect(rule('n5-masu-godan', '待つ')).toBeUndefined();
    expect(rule('n3-chau', '死ぬ')).toBeUndefined(); // 死んじゃう, not 〜ちゃう
  });

  it('leaves those words to the change in their own ending', () => {
    const change = (word: string, reading: string, cls: WordClass, form: InflectForm) =>
      endingChange({ word, reading, cls, meaning: '' }, form);
    expect(change('泳ぐ', 'およぐ', 'godan', 'potential')).toBe('ぐ → げる');
    expect(change('待つ', 'まつ', 'godan', 'masu')).toBe('つ → ちます');
    expect(change('死ぬ', 'しぬ', 'godan', 'chau')).toBe('ぬ → んじゃう');
    expect(change('高い', 'たかい', 'adj-i', 'potential')).toBeUndefined();
  });

  it('never explains a 五段 verb with a rule that ends differently', () => {
    for (const item of INFLECTION_ITEMS) {
      if (item.form === 'group') continue;
      for (const word of item.words.filter((x) => x.cls === 'godan')) {
        const found = ruleFor(item, word);
        const covers = item.rules.filter((r) => r.words.some((x) => x.cls === 'godan'));
        if (!found || covers.length === 1) continue;
        expect(found.words.some((x) => x.word.slice(-1) === word.word.slice(-1))).toBe(true);
      }
    }
  });
});
