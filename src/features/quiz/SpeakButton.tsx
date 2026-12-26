import { Pressable, StyleSheet } from 'react-native';

import { speak } from '@/audio/speech';
import type { Spoken } from '@/engine/spoken';
import { useSettings } from '@/state/settings';
import { Icon } from '@/ui/Icon';
import { useColors } from '@/ui/theme';

/** Small speaker button; hidden in silent mode. */
export function SpeakButton({ say, size = 20 }: { say: Spoken; size?: number }) {
  const c = useColors();
  const { sound, speechRate } = useSettings((s) => s.settings);
  if (!sound || !say.text) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="播放發音"
      hitSlop={10}
      onPress={() => void speak(say, speechRate)}
      style={({ pressed }) => [styles.speak, { backgroundColor: c.primarySoft, opacity: pressed ? 0.6 : 1 }]}>
      <Icon name="soundOn" size={size} color={c.primary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  speak: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
});
