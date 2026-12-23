import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { INFLECTION_ITEMS, inflectionLessons, ITEMS_BY_TYPE } from '@/content';
import type { FormRef, InflectKind } from '@/content/types';
import { formName, parseFormRef } from '@/engine/inflect';
import { isMastered } from '@/engine/srs';
import { beginBlock } from '@/features/beginBlock';
import { RuleTable } from '@/features/quiz/InflectionViews';
import { useProgress } from '@/state/progress';
import { Button, ModalScreen, Pill, Segmented } from '@/ui/controls';
import { Icon } from '@/ui/Icon';
import { MAX_WIDTH, radius, space, useColors } from '@/ui/theme';
import { Txt } from '@/ui/Txt';

/** Every form with a lesson, in the order they are taught. */
const FORMS: readonly FormRef[] = [
  ...new Set(ITEMS_BY_TYPE.inflection.flatMap((i): FormRef[] => (i.type === 'inflection' ? [`${i.kind}.${i.form}`] : []))),
];
const formsOf = (kind: InflectKind) => FORMS.filter((ref) => parseFormRef(ref).kind === kind);

/** 變化表: how verbs and adjectives make each form, with practice on the one shown. */
export default function InflectionScreen() {
  const c = useColors();
  const params = useLocalSearchParams<{ form?: string; from?: string }>();
  const [ref, setRef] = useState<FormRef>(() => FORMS.find((f) => f === params.form) ?? FORMS[0]);
  const cards = useProgress((s) => s.data.cards);
  const { kind, form } = parseFormRef(ref);
  const lessons = inflectionLessons(ref);
  const learned = INFLECTION_ITEMS.filter((i) => cards[i.id]).length;
  // Opened from a card in a block: only look things up, since a new block would replace the unfinished one.
  const canPractise = params.from !== 'card';

  return (
    <ModalScreen>
      <View style={styles.header}>
        <Txt variant="title" style={{ flex: 1 }}>
          動詞・形容詞變化
        </Txt>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="關閉"
          hitSlop={12}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}>
          <Icon name="close" size={22} color={c.textMuted} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.inner}>
          {canPractise && (
            <Button
              label={learned > 0 ? '繼續依序學習' : '從頭開始學'}
              sublabel={`已學 ${learned}/${INFLECTION_ITEMS.length} 課`}
              icon="play"
              onPress={() => beginBlock({ type: 'itemType', itemType: 'inflection' }, { replace: true })}
            />
          )}
          <Segmented<InflectKind>
            options={[
              { label: '動詞', value: 'verb' },
              { label: '形容詞', value: 'adj' },
            ]}
            value={kind}
            onChange={(next) => setRef(formsOf(next)[0])}
          />
          <View style={styles.chips} accessibilityRole="radiogroup">
            {formsOf(kind).map((f) => {
              const selected = f === ref;
              return (
                <Pressable
                  key={f}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  onPress={() => setRef(f)}
                  style={[
                    styles.chip,
                    { backgroundColor: selected ? c.primary : c.surface, borderColor: selected ? c.primary : c.border },
                  ]}>
                  <Txt variant="label" style={{ color: selected ? c.onPrimary : c.text }}>
                    {formName(parseFormRef(f))}
                  </Txt>
                </Pressable>
              );
            })}
          </View>

          {lessons.map((lesson) => {
            const card = cards[lesson.id];
            return (
              <View key={lesson.id} style={styles.lesson}>
                <View style={styles.lessonHeader}>
                  <Txt variant="heading" style={{ flex: 1 }}>
                    {lesson.title}
                  </Txt>
                  <Pill label={lesson.level} tone="muted" />
                  {card && <Pill label={isMastered(card) ? '熟練' : '學過'} tone={isMastered(card) ? 'success' : 'primary'} />}
                </View>
                <Txt color="textMuted">{lesson.use}</Txt>
                <RuleTable rules={lesson.rules} form={lesson.form} />
                <Txt>{lesson.explain}</Txt>
              </View>
            );
          })}

          {canPractise && (
            <Button
              variant="secondary"
              label={`練習${kind === 'adj' ? '形容詞的' : ''}「${formName({ kind, form })}」`}
              icon="play"
              onPress={() => beginBlock({ type: 'form', form: ref }, { replace: true })}
            />
          )}
        </View>
      </ScrollView>
    </ModalScreen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, paddingVertical: space.md },
  content: { paddingHorizontal: space.lg, paddingBottom: space.xxl, alignItems: 'center' },
  inner: { width: '100%', maxWidth: MAX_WIDTH, gap: space.lg },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: space.md, minHeight: 40, justifyContent: 'center' },
  lesson: { gap: space.sm },
  lessonHeader: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
});
