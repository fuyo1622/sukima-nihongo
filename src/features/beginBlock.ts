import { router } from 'expo-router';

import { prepareSpeech } from '@/audio/speech';
import type { BlockMode } from '@/engine/blockBuilder';
import { notify } from '@/lib/confirm';
import { useSettings } from '@/state/settings';
import { startBlock } from '@/state/actions';

/**
 * Builds a block and opens the session screen, or explains why there is nothing to study. `replace` puts the
 * session in place of the current screen, for modals that should not be waiting behind it.
 */
export function beginBlock(mode: BlockMode, { replace = false } = {}): void {
  if (startBlock(mode)) {
    if (useSettings.getState().settings.sound) prepareSpeech();
    if (replace) router.replace('/session');
    else router.push('/session');
    return;
  }
  if (mode.type === 'review') {
    notify('目前沒有要複習的內容', '先學一些新內容吧！學過的項目會在最適合的時間回來讓你複習。');
  } else {
    notify('這個範圍已經學完了', '到「課程」選擇其他程度，或做一次複習。');
  }
}
