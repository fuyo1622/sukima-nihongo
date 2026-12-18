import { useSyncExternalStore } from 'react';
import { Appearance, AppState, type ColorSchemeName } from 'react-native';

import { useSettings, type ThemePref } from '@/state/settings';

export type Scheme = 'light' | 'dark';

const norm = (s: ColorSchemeName | null | undefined): Scheme => (s === 'dark' ? 'dark' : 'light');

/**
 * The phone's light/dark setting, ignoring what it reports while the app is in the background.
 * iOS renders the app in both appearances for its app-switcher snapshots and tells the app each
 * time; following those turned the app dark after the learner left it and came back. The real
 * setting is read again when the app becomes active.
 */
export function schemeTracker(read: () => ColorSchemeName | null | undefined, inBackground: () => boolean) {
  let current = norm(read());
  const listeners = new Set<() => void>();
  const set = (next: Scheme) => {
    if (next === current) return;
    current = next;
    listeners.forEach((l) => l());
  };
  return {
    get: () => current,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    onAppearance(scheme: ColorSchemeName | null | undefined) {
      if (!inBackground()) set(norm(scheme));
    },
    onActive() {
      set(norm(read()));
    },
  };
}

let system: ReturnType<typeof schemeTracker> | null = null;

function systemTracker() {
  if (system) return system;
  const tracker = schemeTracker(
    () => Appearance.getColorScheme(),
    () => AppState.currentState === 'background' || AppState.currentState === 'inactive',
  );
  Appearance.addChangeListener(({ colorScheme }) => tracker.onAppearance(colorScheme));
  AppState.addEventListener('change', (state) => {
    if (state === 'active') tracker.onActive();
  });
  system = tracker;
  return tracker;
}

/** 外觀 setting: 跟隨系統 follows the phone, the others fix the theme. */
export function resolveScheme(pref: ThemePref, systemScheme: Scheme): Scheme {
  return pref === 'system' ? systemScheme : pref;
}

export function useScheme(): Scheme {
  const tracker = systemTracker();
  const systemScheme = useSyncExternalStore(tracker.subscribe, tracker.get, tracker.get);
  const pref = useSettings((s) => s.settings.theme);
  return resolveScheme(pref, systemScheme);
}
