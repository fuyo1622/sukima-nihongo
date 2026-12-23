import { create } from 'zustand';

import type { Level } from '@/content/types';
import type { Focus } from '@/engine/blockBuilder';

import { loadJSON, saveJSON } from './storage';

export type BlockMinutes = 1 | 3 | 5;
/** 外觀: follow the phone's light/dark setting, or fix one. */
export type ThemePref = 'system' | 'light' | 'dark';

export interface Settings {
  onboarded: boolean;
  /** 有聲模式. Off = no listening questions and nothing is played. */
  sound: boolean;
  autoPlay: boolean;
  speechRate: number;
  furigana: boolean;
  blockMinutes: BlockMinutes;
  /** Blocks per day. */
  dailyGoal: number;
  difficultyMode: 'auto' | 'manual';
  manualLevel: Level;
  focus: Focus;
  haptics: boolean;
  theme: ThemePref;
  /**
   * Move on automatically after a correct answer. Off by default: every answer waits for 繼續.
   * (Replaces the old `autoAdvance`, which was on by default, so earlier installs start off too.)
   */
  autoNext: boolean;
  /** When the learner last saved a backup file (備份學習紀錄). */
  lastBackupAt: number | null;
  /** Web app: the build that last ran, to say after an update that progress was kept. */
  lastBuild: string | null;
}

export const DEFAULT_SETTINGS: Settings = {
  onboarded: false,
  sound: true,
  autoPlay: true,
  speechRate: 1,
  furigana: true,
  blockMinutes: 3,
  dailyGoal: 3,
  difficultyMode: 'auto',
  manualLevel: 'N5',
  focus: { vocab: true, kanji: true, grammar: true, inflection: true },
  haptics: true,
  theme: 'system',
  autoNext: false,
  lastBackupAt: null,
  lastBuild: null,
};

const KEY = 'settings:v1';

/** Saved (or backed-up) settings over the defaults, dropping keys this version no longer uses. */
export function withDefaults(saved: Partial<Settings> & { autoAdvance?: unknown }): Settings {
  const { autoAdvance: _dropped, ...rest } = saved;
  return { ...DEFAULT_SETTINGS, ...rest, focus: { ...DEFAULT_SETTINGS.focus, ...rest.focus } };
}

interface SettingsStore {
  settings: Settings;
  hydrate: () => Promise<void>;
  update: (patch: Partial<Settings>) => void;
}

export const useSettings = create<SettingsStore>()((set, get) => ({
  settings: DEFAULT_SETTINGS,
  hydrate: async () => {
    const saved = await loadJSON<Partial<Settings>>(KEY);
    if (saved) {
      set({ settings: withDefaults(saved) });
    }
  },
  update: (patch) => {
    const settings = { ...get().settings, ...patch };
    set({ settings });
    saveJSON(KEY, settings);
  },
}));
