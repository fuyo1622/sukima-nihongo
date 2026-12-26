/**
 * One <audio> element for every clip. iPhones only let a page play sound by itself through an element that was
 * first played during a tap, and expo-audio makes a new element for each source, so it isn't used here.
 */
let audio: HTMLAudioElement | null = null;
let unlocked: 'no' | 'trying' | 'yes' = 'no';
let settle: ((played: boolean) => void) | null = null;

/** 50 ms of silence. */
function silence(): string {
  const rate = 8000;
  const size = rate / 20;
  const view = new DataView(new ArrayBuffer(44 + size));
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + size, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, rate, true);
  view.setUint32(28, rate, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true); // bits; 8-bit silence is 0x80
  text(36, 'data');
  view.setUint32(40, size, true);
  for (let i = 44; i < 44 + size; i++) view.setUint8(i, 0x80);
  return URL.createObjectURL(new Blob([view], { type: 'audio/wav' }));
}

function finish(played: boolean): void {
  const done = settle;
  settle = null;
  done?.(played);
}

function element(): HTMLAudioElement {
  if (!audio) {
    audio = new Audio();
    audio.addEventListener('ended', () => finish(true));
    audio.addEventListener('error', () => finish(false));
  }
  return audio;
}

/** Call while handling a tap, before the first clip has to play without one. */
export function unlockPlayer(): void {
  if (unlocked !== 'no' || settle) return;
  unlocked = 'trying';
  const el = element();
  el.src = silence();
  el.play().then(
    () => (unlocked = 'yes'),
    () => {
      if (unlocked === 'trying') unlocked = 'no'; // not during a tap, or a clip already took over
    },
  );
}

/** Plays one clip at a time. Resolves true once it ended or was stopped, false when it can't be played. */
export function playClip(uri: string, rate: number): Promise<boolean> {
  stopClip();
  return new Promise((resolve) => {
    settle = resolve;
    const el = element();
    el.src = uri;
    el.defaultPlaybackRate = rate; // what a new source starts with
    el.playbackRate = rate; // slower without sounding deeper: preservesPitch is on by default
    el.play().then(
      () => (unlocked = 'yes'),
      () => {
        if (settle === resolve) finish(false);
      },
    );
  });
}

export function stopClip(): void {
  if (!settle) return;
  audio?.pause();
  finish(true);
}
