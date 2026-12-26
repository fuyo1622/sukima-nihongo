import { Platform, StyleSheet, View } from 'react-native';

import { openVoiceSettings } from '@/audio/speech';
import { useSettings } from '@/state/settings';
import { useVoice } from '@/state/voice';
import { Button, Card } from '@/ui/controls';
import { Icon } from '@/ui/Icon';
import { space, useColors } from '@/ui/theme';
import { Txt } from '@/ui/Txt';

const HOW_TO = Platform.select({
  android: '可以在手機的「文字轉語音」設定中，替語音引擎（例如 Google 語音服務）下載「日文」語音資料，下載完回到這裡即可。',
  ios: '可以到「設定 › 輔助使用 › 朗讀內容 › 聲音 › 日文」下載一個語音，下載完回到這裡即可。',
  default: '可以換一個有日文語音的瀏覽器，或在電腦的語音設定中加入日文。',
});

/** Nothing can play: this recording isn't on the phone, and the phone has no Japanese voice to step in. */
export function VoiceHint() {
  const c = useColors();
  const sound = useSettings((s) => s.settings.sound);
  const missing = useVoice((s) => s.status === 'missing');
  if (!sound || !missing) return null;
  return (
    <Card tone="warning" style={styles.card}>
      <View style={styles.title}>
        <Icon name="warning" size={20} color={c.warning} />
        <Txt variant="heading">現在播不出發音</Txt>
      </View>
      <Txt>
        這個發音還沒下載，請確認網路連線；恢復之前，聽力題會先換成看的題目。想在沒有網路時也有備用發音，{HOW_TO}
      </Txt>
      {Platform.OS === 'android' && <Button variant="secondary" size="md" icon="settings" label="開啟文字轉語音設定" onPress={openVoiceSettings} />}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.sm },
  title: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
});
