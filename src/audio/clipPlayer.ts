import { createAudioPlayer, type AudioPlayer } from 'expo-audio';

let player: AudioPlayer | null = null;
let settle: ((played: boolean) => void) | null = null;

function finish(played: boolean): void {
  const done = settle;
  settle = null;
  done?.(played);
}

function getPlayer(): AudioPlayer {
  if (!player) {
    player = createAudioPlayer(null);
    player.addListener('playbackStatusUpdate', (status) => {
      if (status.error) finish(false);
      else if (status.didJustFinish) finish(true);
    });
  }
  return player;
}

/** Only browsers need this (see clipPlayer.web.ts). */
export function unlockPlayer(): void {}

/** Plays one clip at a time. Resolves true once it ended or was stopped, false when it can't be played. */
export function playClip(uri: string, rate: number): Promise<boolean> {
  stopClip();
  return new Promise((resolve) => {
    settle = resolve;
    try {
      const p = getPlayer();
      p.replace({ uri });
      p.shouldCorrectPitch = true;
      p.setPlaybackRate(rate, 'high');
      p.play();
    } catch (e) {
      console.warn('audio: could not play a clip', e);
      finish(false);
    }
  });
}

export function stopClip(): void {
  if (!settle) return;
  player?.pause();
  finish(true);
}
