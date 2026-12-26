/** The browser side of recorded clips: storage, playback and downloading ahead, with fakes for the browser. */
import { clipKey } from '@/engine/spoken';

const names = { ねこ: `${clipKey('ねこ')}aaa`, いぬ: `${clipKey('いぬ')}bbb`, とり: `${clipKey('とり')}ccc` };
const say = (text: string) => ({ ruby: text, text });

class FakeAudio {
  static last: FakeAudio;
  static allowed = true;
  src = '';
  playbackRate = 1;
  defaultPlaybackRate = 1;
  paused = true;
  private handlers: Record<string, () => void> = {};
  constructor() {
    FakeAudio.last = this;
  }
  addEventListener(type: string, handler: () => void) {
    this.handlers[type] = handler;
  }
  play() {
    if (!FakeAudio.allowed) return Promise.reject(new Error('NotAllowedError'));
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
  emit(type: string) {
    this.handlers[type]();
  }
}

function browser({ online = true, type = 'audio/mpeg' } = {}) {
  const stored = new Map<string, Response>();
  const state = { online, stored };
  const fetch = jest.fn(async (url: string) => {
    if (!state.online) throw new TypeError('Failed to fetch');
    return new Response(`sound of ${url}`, { headers: { 'content-type': type } });
  });
  const cache = {
    match: async (url: string) => stored.get(url)?.clone(),
    put: async (url: string, response: Response) => void stored.set(url, response),
    delete: async (url: string) => stored.delete(url),
  };
  let blobs = 0;
  Object.assign(globalThis, {
    fetch,
    caches: { open: jest.fn(async () => cache) },
    Audio: FakeAudio,
  });
  URL.createObjectURL = jest.fn(() => `blob:${++blobs}`);
  URL.revokeObjectURL = jest.fn();
  FakeAudio.allowed = true;
  let loaded!: {
    store: typeof import('../clipStore.web');
    player: typeof import('../clipPlayer.web');
    clips: typeof import('../clips');
  };
  jest.isolateModules(() => {
    jest.doMock('@/content/data/audio.json', () => ({ voice: 'morioki', clips: Object.values(names).join('') }));
    /* eslint-disable @typescript-eslint/no-require-imports */
    jest.doMock('../clipStore', () => require('../clipStore.web'));
    loaded = { store: require('../clipStore.web'), player: require('../clipPlayer.web'), clips: require('../clips') };
    /* eslint-enable @typescript-eslint/no-require-imports */
  });
  return { ...loaded, fetch, state };
}

const real = { fetch: globalThis.fetch, create: URL.createObjectURL, revoke: URL.revokeObjectURL };
afterEach(() => {
  globalThis.fetch = real.fetch;
  URL.createObjectURL = real.create;
  URL.revokeObjectURL = real.revoke;
});

describe('storage', () => {
  it('downloads a clip once and plays it without a connection afterwards', async () => {
    const { store, fetch, state } = browser();
    expect(await store.openClip('abc')).toBe('blob:1');
    state.online = false;
    expect(await store.openClip('abc')).toBe('blob:2');
    expect(fetch.mock.calls).toEqual([['/audio/abc.mp3']]);
    expect(await store.openClip('other')).toBeNull();
  });

  it('does not store the app page that some hosts send for a missing file', async () => {
    const { store, state } = browser({ type: 'text/html' });
    expect(await store.openClip('abc')).toBeNull();
    expect(await store.saveClip('abc')).toBe(false);
    expect(state.stored.size).toBe(0);
  });

  it('downloads a dropped clip again', async () => {
    const { store, fetch } = browser();
    await store.saveClip('abc');
    await store.dropClip('abc');
    await store.saveClip('abc');
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe('playback', () => {
  it('uses one audio element throughout, so an iPhone keeps allowing it', async () => {
    const { player } = browser();
    player.unlockPlayer();
    const element = FakeAudio.last;
    const first = player.playClip('blob:a', 0.75);
    expect(element).toMatchObject({ src: 'blob:a', playbackRate: 0.75, paused: false });
    element.emit('ended');
    expect(await first).toBe(true);
    const second = player.playClip('blob:b', 1);
    expect(FakeAudio.last).toBe(element);
    player.stopClip();
    expect(await second).toBe(true);
    expect(element.paused).toBe(true);
  });

  it('unlocks once, and tries again at the next tap when the browser refused', async () => {
    const { player } = browser();
    const play = jest.spyOn(FakeAudio.prototype, 'play');
    FakeAudio.allowed = false;
    player.unlockPlayer();
    player.unlockPlayer();
    expect(play).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    await Promise.resolve();
    FakeAudio.allowed = true;
    player.unlockPlayer();
    await Promise.resolve();
    player.unlockPlayer();
    expect(play).toHaveBeenCalledTimes(2);
    play.mockRestore();
  });

  it('reports a clip the browser refuses or cannot decode', async () => {
    const { player } = browser();
    FakeAudio.allowed = false;
    expect(await player.playClip('blob:a', 1)).toBe(false);
    FakeAudio.allowed = true;
    const broken = player.playClip('blob:b', 1);
    FakeAudio.last.emit('error');
    expect(await broken).toBe(false);
  });
});

describe('downloading ahead', () => {
  it('finds clips by their text and fetches each one once', async () => {
    const { clips, state } = browser();
    expect(clips.clipName(say('ねこ'))).toBe(names.ねこ);
    expect(clips.clipName(say('うさぎ'))).toBeUndefined();
    await clips.fetchClips([say('ねこ'), say('うさぎ'), say('いぬ'), say('ねこ'), say('とり')]);
    expect([...state.stored.keys()].sort()).toEqual(Object.values(names).map((n) => `/audio/${n}.mp3`).sort());
  });

  it('gives up at the first failure instead of trying every file offline', async () => {
    const { clips, fetch } = browser({ online: false });
    await clips.fetchClips([...Array(50)].flatMap(() => [say('ねこ'), say('いぬ'), say('とり')]));
    expect(fetch.mock.calls.length).toBeLessThanOrEqual(3);
  });
});
