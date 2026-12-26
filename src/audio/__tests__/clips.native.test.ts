/** The phone side of recorded clips, with fakes for the file system and the audio player. */
type Listener = (status: { didJustFinish?: boolean; error?: string }) => void;

function phone() {
  const files = new Map<string, string>();
  const state = { online: true, cutOff: false, files };
  class File {
    uri: string;
    constructor(folder: { uri: string }, name: string) {
      this.uri = `${folder.uri}/${name}`;
    }
    get exists() {
      return files.has(this.uri);
    }
    delete() {
      if (!files.delete(this.uri)) throw new Error('no such file');
    }
    async move(to: File) {
      files.set(to.uri, files.get(this.uri)!);
      files.delete(this.uri);
    }
    static downloadFileAsync = jest.fn(async (url: string, to: File) => {
      if (!state.online) throw new Error('offline');
      files.set(to.uri, state.cutOff ? 'half' : `sound of ${url}`);
      if (state.cutOff) throw new Error('connection lost');
      return to;
    });
  }
  class Directory {
    uri: string;
    constructor(parent: string, name: string) {
      this.uri = `${parent}/${name}`;
    }
    create() {}
  }
  let listener: Listener = () => undefined;
  const player = {
    replace: jest.fn(),
    play: jest.fn(),
    pause: jest.fn(),
    setPlaybackRate: jest.fn(),
    shouldCorrectPitch: false,
    addListener: (_event: string, l: Listener) => (listener = l),
  };
  const createAudioPlayer = jest.fn(() => player);
  let loaded!: { store: typeof import('../clipStore'); play: typeof import('../clipPlayer') };
  jest.isolateModules(() => {
    jest.doMock('expo-file-system', () => ({ File, Directory, Paths: { cache: 'file:///cache' } }));
    jest.doMock('expo-audio', () => ({ createAudioPlayer }));
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    loaded = { store: require('../clipStore'), play: require('../clipPlayer') };
  });
  return { ...loaded, state, player, createAudioPlayer, download: File.downloadFileAsync, emit: (s: Parameters<Listener>[0]) => listener(s) };
}

const stored = 'file:///cache/voice/abc.mp3';

describe('storage', () => {
  it('downloads a clip once, also when asked twice at the same time, and keeps it for offline use', async () => {
    const { store, state, download } = phone();
    expect(await Promise.all([store.openClip('abc'), store.saveClip('abc')])).toEqual([stored, true]);
    state.online = false;
    expect(await store.openClip('abc')).toBe(stored);
    expect(download).toHaveBeenCalledTimes(1);
    expect(download.mock.calls[0][0]).toBe('https://sukima-nihongo.vercel.app/audio/abc.mp3');
    expect(await store.openClip('other')).toBeNull();
  });

  it('never takes a half-downloaded clip for a whole one', async () => {
    const { store, state } = phone();
    state.cutOff = true;
    expect(await store.openClip('abc')).toBeNull();
    state.cutOff = false;
    expect(await store.openClip('abc')).toBe(stored);
    expect(state.files.get(stored)).toMatch(/^sound of/);
  });

  it('drops a broken clip, and one that is already gone', async () => {
    const { store, state } = phone();
    await store.saveClip('abc');
    await store.dropClip('abc');
    expect(state.files.size).toBe(0);
    await expect(store.dropClip('abc')).resolves.toBeUndefined();
  });
});

describe('playback', () => {
  it('plays clips one after another on one player, at the chosen speed', async () => {
    const { play, player, createAudioPlayer, emit } = phone();
    const first = play.playClip('file:///a.mp3', 0.75);
    expect(player.setPlaybackRate).toHaveBeenLastCalledWith(0.75, 'high');
    expect(player.shouldCorrectPitch).toBe(true);
    emit({});
    emit({ didJustFinish: true });
    expect(await first).toBe(true);
    const second = play.playClip('file:///b.mp3', 1);
    play.stopClip();
    expect(await second).toBe(true);
    expect(player.pause).toHaveBeenCalledTimes(1);
    expect(createAudioPlayer).toHaveBeenCalledTimes(1);
  });

  it('reports a clip that cannot be played', async () => {
    const { play, player, emit } = phone();
    const broken = play.playClip('file:///a.mp3', 1);
    emit({ error: 'decoder' });
    expect(await broken).toBe(false);
    player.play.mockImplementationOnce(() => {
      throw new Error('released');
    });
    jest.spyOn(console, 'warn').mockImplementationOnce(() => undefined);
    expect(await play.playClip('file:///b.mp3', 1)).toBe(false);
  });
});
