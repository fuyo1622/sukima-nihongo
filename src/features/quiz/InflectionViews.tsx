import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { alignRuby } from '@/content/text';
import type { FormRef, InflectForm, InflectionItem, InflectRule, InflectWord } from '@/content/types';
import { inflectQuiz, inflectWord, type Step } from '@/engine/exercises';
import { CLASS_LABEL, endingChange, formName, inflect, inflectedRuby, parseFormRef, ruleFor } from '@/engine/inflect';
import { spokenInflectQuiz, spokenWord } from '@/engine/spoken';
import { useSettings } from '@/state/settings';
import { Card, Pill } from '@/ui/controls';
import { Icon } from '@/ui/Icon';
import { Ruby } from '@/ui/Ruby';
import { radius, space, useColors } from '@/ui/theme';
import { Txt } from '@/ui/Txt';

import { SpeakButton } from './SpeakButton';

/** 書く → 書いて, with readings (来ない is only clear with こ above it) and the result spoken on tap. */
export function InflectedPair({ word, form, size = 20 }: { word: InflectWord; form: InflectForm; size?: number }) {
  const c = useColors();
  const result = inflect(word, form);
  if (!result) return null;
  return (
    <View style={styles.pair}>
      <View style={styles.pairText}>
        <Ruby text={alignRuby(word.word, word.reading)} size={size} />
        <View style={{ paddingBottom: size * 0.3 }}>
          <Icon name="next" size={Math.round(size * 0.8)} color={c.textFaint} />
        </View>
        <Ruby text={inflectedRuby(result)} size={size} bold />
      </View>
      <SpeakButton say={spokenWord(result.word, result.reading)} size={16} />
    </View>
  );
}

/** The rules of a lesson, each with its sample words. */
export function RuleTable({ rules, form }: { rules: readonly InflectRule[]; form: InflectForm }) {
  const c = useColors();
  return (
    <Card style={{ gap: space.md }}>
      {rules.map((rule, i) => (
        <View
          key={rule.text + i}
          style={[{ gap: space.xs }, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border, paddingTop: space.md }]}>
          <Txt variant="label" color="primary">
            {rule.text}
          </Txt>
          {form === 'group' ? (
            <View style={styles.samples}>
              {rule.words.map((w) => (
                <Ruby key={w.word} text={alignRuby(w.word, w.reading)} size={20} />
              ))}
            </View>
          ) : (
            rule.words.map((w) => <InflectedPair key={w.word} word={w} form={form} />)
          )}
        </View>
      ))}
    </Card>
  );
}

/** Links from a card to 變化表, for a grammar point (or a question) that depends on a form. */
export function FormLinks({ forms }: { forms: readonly FormRef[] }) {
  const c = useColors();
  return (
    <View style={styles.links}>
      {forms.map((ref) => {
        const { kind, form } = parseFormRef(ref);
        const label =
          form === 'group' ? '怎麼分動詞類型？' : `${kind === 'adj' ? '形容詞：' : ''}${formName({ kind, form })}怎麼變？`;
        return (
          <Pressable
            key={ref}
            accessibilityRole="link"
            accessibilityLabel={label}
            hitSlop={6}
            onPress={() => router.push({ pathname: '/inflection', params: { form: ref, from: 'card' } })}
            style={({ pressed }) => [styles.link, { borderColor: c.primary, opacity: pressed ? 0.6 : 1 }]}>
            <Icon name="book" size={14} color={c.primary} />
            <Txt variant="caption" color="primary" weight="600">
              {label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Answer card: the word, its form, and the rule behind it. */
export function InflectionSummary({ item, step }: { item: InflectionItem; step: Step }) {
  const furigana = useSettings((s) => s.settings.furigana);
  const word = inflectWord(item, step.kind, step.variant);
  const rule = ruleFor(item, word)?.text ?? endingChange(word, item.form) ?? item.title;
  const quiz = step.kind === 'inflect_cloze' ? inflectQuiz(item, step.variant) : undefined;
  return (
    <View style={{ gap: space.sm }}>
      {quiz && (
        <View style={{ gap: 2 }}>
          <View style={styles.rowTop}>
            <View style={{ flex: 1 }}>
              <Ruby text={quiz.ja} fill={quiz.answer} size={18} showRuby={furigana} />
            </View>
            <SpeakButton say={spokenInflectQuiz(quiz, item.form)} size={16} />
          </View>
          {quiz.zh && <Txt color="textMuted">{quiz.zh}</Txt>}
        </View>
      )}
      {item.form === 'group' ? (
        <View style={styles.pair}>
          <Ruby text={alignRuby(word.word, word.reading)} size={24} />
          <SpeakButton say={spokenWord(word.word, word.reading)} />
        </View>
      ) : (
        <InflectedPair word={word} form={item.form} size={24} />
      )}
      <View style={styles.links}>
        <Pill label={CLASS_LABEL[word.cls]} />
        <Txt style={{ flexShrink: 1 }}>{rule}</Txt>
      </View>
      <FormLinks forms={[`${item.kind}.${item.form}`]} />
    </View>
  );
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  pairText: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: space.sm, flexShrink: 1 },
  samples: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', columnGap: space.lg, rowGap: space.xs },
  links: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: 6,
  },
  rowTop: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
});
