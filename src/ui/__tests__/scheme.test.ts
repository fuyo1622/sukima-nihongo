import type { ColorSchemeName } from 'react-native';

import { resolveScheme, schemeTracker } from '../scheme';

function setup(initial: ColorSchemeName | null) {
  const phone: { scheme: ColorSchemeName | null; background: boolean } = { scheme: initial, background: false };
  const tracker = schemeTracker(
    () => phone.scheme,
    () => phone.background,
  );
  const changes: string[] = [];
  tracker.subscribe(() => changes.push(tracker.get()));
  return { phone, tracker, changes };
}

describe('schemeTracker', () => {
  it('follows the phone while the app is in use', () => {
    const { phone, tracker, changes } = setup('light');
    phone.scheme = 'dark';
    tracker.onAppearance('dark');
    expect(tracker.get()).toBe('dark');
    expect(changes).toEqual(['dark']);
  });

  it('ignores the dark snapshot iOS takes while the app is in the background', () => {
    const { phone, tracker, changes } = setup('light');
    phone.background = true;
    tracker.onAppearance('dark'); // app-switcher snapshot in the other appearance
    tracker.onAppearance('light');
    tracker.onAppearance('dark');
    phone.background = false;
    tracker.onActive(); // back in the app: the phone is still light
    expect(tracker.get()).toBe('light');
    expect(changes).toEqual([]);
  });

  it('picks up a real change made while the app was away', () => {
    const { phone, tracker } = setup('light');
    phone.background = true;
    phone.scheme = 'dark'; // e.g. the phone switched to dark at sunset
    tracker.onAppearance('dark');
    expect(tracker.get()).toBe('light');
    phone.background = false;
    tracker.onActive();
    expect(tracker.get()).toBe('dark');
  });

  it('treats an unknown scheme as light', () => {
    expect(setup(null).tracker.get()).toBe('light');
  });
});

describe('resolveScheme', () => {
  it('uses the 外觀 setting over the phone unless it is 跟隨系統', () => {
    expect(resolveScheme('system', 'dark')).toBe('dark');
    expect(resolveScheme('system', 'light')).toBe('light');
    expect(resolveScheme('light', 'dark')).toBe('light');
    expect(resolveScheme('dark', 'light')).toBe('dark');
  });
});
