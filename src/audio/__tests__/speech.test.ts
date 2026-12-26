/** Voice choice and failover, run against a fake TTS engine on each platform. */
type FakeVoice = { identifier: string; name: string; quality: 'Default' | 'Enhanced'; language: string };

const voice = (identifier: string, language = 'ja-JP', quality: FakeVoice['quality'] = 'Default'): FakeVoice => ({
  identifier,
  name: identifier,
  quality,
  language,
});

/** A text as the app passes it on; the clip is looked up by `ruby`. */
const word = (text: string, ruby = text) => ({ ruby, text });

/** What speech.ts passes to expo-speech's `speak`. */
interface FakeOptions {
  language: string;
  voice: string;
  rate: number;
  onStart: () => void;
  onDone: () => void;
  onStopped: () => void;
  onError: (error: Error) => void;
}

/** Recorded clips: which texts have one, whether it can be downloaded, and whether it plays. */
interface FakeClips {
  names: Record<string, string>;
  open?: (name: string) => Promise<string | null>;
  play?: () => Promise<boolean>;
}

/** `finishes`: the fake engine reports the end of each utterance right away (tests of the wait turn it off). */
function load(os: 'ios' | 'android' | 'web', voices: FakeVoice[], { finishes = true, clips }: { finishes?: boolean; clips?: FakeClips } = {}) {
  const player = {
    unlockPlayer: jest.fn(),
    playClip: jest.fn((_uri: string, _rate: number) => clips?.play?.() ?? Promise.resolve(true)),
    stopClip: jest.fn(),
  };
  const store = {
    openClip: jest.fn((name: string) => clips?.open?.(name) ?? Promise.resolve(`file:///${name}.mp3`)),
    dropClip: jest.fn(() => Promise.resolve()),
  };
  const speak = jest.fn((_text: string, options: FakeOptions) => {
    if (finishes) queueMicrotask(() => options.onDone());
  });
  let loaded!: { speech: typeof import('../speech'); voice: typeof import('@/state/voice') };
  // A fresh copy of the module per test, so voice lists and failures don't leak between tests.
  jest.isolateModules(() => {
    jest.doMock('react-native', () => ({
      Platform: { OS: os },
      Linking: { sendIntent: jest.fn(() => Promise.resolve()) },
      TurboModuleRegistry: { get: () => null }, // looked up by expo-modules-core while loading
    }));
    jest.doMock('../clipPlayer', () => player);
    jest.doMock('../clipStore', () => store);
    jest.doMock('../clips', () => ({ hasClips: !!clips, clipName: (what: { ruby: string }) => clips?.names[what.ruby] }));
    jest.doMock('expo-audio', () => ({ setAudioModeAsync: jest.fn(() => Promise.resolve()) }));
    jest.doMock('expo-speech', () => ({
      VoiceQuality: { Default: 'Default', Enhanced: 'Enhanced' },
      getAvailableVoicesAsync: jest.fn(() => Promise.resolve(voices)),
      speak,
      stop: jest.fn(() => Promise.resolve()),
    }));
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    loaded = { speech: require('../speech'), voice: require('@/state/voice') };
  });
  return {
    ...loaded,
    ...player,
    ...store,
    speak,
    status: () => loaded.voice.useVoice.getState().status,
    call: (i: number) => ({ text: speak.mock.calls[i][0] as string, options: speak.mock.calls[i][1] }),
  };
}

describe('recorded clips', () => {
  const kyoko = voice('com.apple.voice.compact.ja-JP.Kyoko');
  const names = { '{橋|はし}': 'bridge', '{箸|はし}': 'chopsticks' };

  it('plays the clip of the word that is meant, at the chosen speed, instead of the phone voice', async () => {
    const t = load('ios', [kyoko], { clips: { names } });
    await t.speech.speak(word('はし', '{箸|はし}'), 0.75);
    expect(t.playClip.mock.calls).toEqual([['file:///chopsticks.mp3', 0.75]]);
    expect(t.speak).not.toHaveBeenCalled();
  });

  it('uses the phone voice for a text without a clip, and when the clip cannot be downloaded', async () => {
    const t = load('ios', [kyoko], { clips: { names, open: () => Promise.resolve(null) } });
    await t.speech.speak(word('ねこ'));
    await t.speech.speak(word('はし', '{橋|はし}'));
    expect(t.playClip).not.toHaveBeenCalled();
    expect(t.speak.mock.calls.map(([text]) => text)).toEqual(['ねこ', 'はし']);
  });

  it('does not wait long for a slow download', async () => {
    jest.useFakeTimers();
    const t = load('ios', [kyoko], { clips: { names, open: () => new Promise(() => undefined) } });
    void t.speech.speak(word('はし', '{橋|はし}'));
    await jest.advanceTimersByTimeAsync(1900);
    expect(t.speak).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(200);
    expect(t.speak).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });

  it('throws away a clip that does not play and speaks instead', async () => {
    const t = load('ios', [kyoko], { clips: { names, play: () => Promise.resolve(false) } });
    await t.speech.speak(word('はし', '{橋|はし}'));
    expect(t.dropClip).toHaveBeenCalledWith('bridge');
    expect(t.speak).toHaveBeenCalledTimes(1);
  });

  it('stays quiet when the learner moved on while the clip was loading', async () => {
    let arrive!: (uri: string) => void;
    const t = load('ios', [kyoko], { clips: { names, open: () => new Promise((resolve) => (arrive = resolve)) } });
    const spoken = t.speech.speak(word('はし', '{橋|はし}'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    t.speech.stopSpeaking();
    arrive('file:///bridge.mp3');
    await spoken;
    expect(t.stopClip).toHaveBeenCalled();
    expect(t.playClip).not.toHaveBeenCalled();
    expect(t.speak).not.toHaveBeenCalled();
  });

  it('needs no Japanese voice on the phone, and says so only once something could not be played', async () => {
    let online = true;
    const open = (name: string) => Promise.resolve(online ? name : null);
    const t = load('android', [voice('cmn-tw-x-ctc-local', 'zh-TW')], { clips: { names, open } });
    await t.speech.checkVoices();
    expect(t.status()).toBe('ready');
    online = false;
    await t.speech.speak(word('はし', '{橋|はし}'));
    expect(t.speak).not.toHaveBeenCalled();
    expect(t.status()).toBe('missing');
    online = true;
    await t.speech.speak(word('はし', '{橋|はし}'));
    expect(t.status()).toBe('ready');
  });
});

describe('speech on Android', () => {
  it('prefers an on-device voice and asks for the bare language code', async () => {
    const t = load('android', [
      voice('ja-jp-x-htm-network', 'ja-JP', 'Enhanced'),
      voice('ja-jp-x-htm-local'),
      voice('cmn-tw-x-ctc-local', 'zh-TW'),
    ]);
    await t.speech.speak(word('ねこ'));
    expect(t.speak).toHaveBeenCalledTimes(1);
    expect(t.call(0).text).toBe('ねこ');
    expect(t.call(0).options).toMatchObject({ language: 'ja', voice: 'ja-jp-x-htm-local' });
    expect(t.status()).toBe('ready');
  });

  it('stays silent without a Japanese voice instead of using the Chinese default', async () => {
    const t = load('android', [voice('cmn-tw-x-ctc-local', 'zh-TW')]);
    await t.speech.speak(word('日本'));
    expect(t.speak).not.toHaveBeenCalled();
    expect(t.status()).toBe('missing');
  });

  it('falls back to the next voice when one fails, and reports missing when all fail', async () => {
    const t = load('android', [voice('ja-jp-x-htm-local'), voice('ja-jp-x-htm-network')]);
    await t.speech.speak(word('いぬ'));
    t.call(0).options.onError(new Error('not installed'));
    expect(t.speak).toHaveBeenCalledTimes(2);
    expect(t.call(1)).toMatchObject({ text: 'いぬ', options: { voice: 'ja-jp-x-htm-network' } });
    expect(t.status()).toBe('ready');

    t.call(1).options.onError(new Error('offline'));
    expect(t.speak).toHaveBeenCalledTimes(2);
    expect(t.status()).toBe('missing');

    // Every voice gets another chance on the next word, and a voice that plays clears the warning.
    await t.speech.speak(word('とり'));
    expect(t.call(2).options.voice).toBe('ja-jp-x-htm-local');
    t.call(2).options.onStart();
    expect(t.status()).toBe('ready');
  });

  it('plays only the latest of two quick taps', async () => {
    const t = load('android', [voice('ja-jp-x-htm-local')]);
    await Promise.all([t.speech.speak(word('いぬ')), t.speech.speak(word('ねこ'))]);
    expect(t.speak).toHaveBeenCalledTimes(1);
    expect(t.call(0).text).toBe('ねこ');
  });

  it('ignores errors from a word the learner has already moved past', async () => {
    const t = load('android', [voice('ja-jp-x-htm-local'), voice('ja-jp-x-htm-network')]);
    await t.speech.speak(word('いぬ'));
    t.speech.stopSpeaking();
    t.call(0).options.onError(new Error('interrupted'));
    expect(t.speak).toHaveBeenCalledTimes(1);
    await t.speech.speak(word('とり'));
    expect(t.call(1).options.voice).toBe('ja-jp-x-htm-local');
  });
});

describe('speech on Apple devices', () => {
  const eddy = { ...voice('com.apple.eloquence.ja-JP.Eddy'), name: 'Eddy' };
  const kyoko = { ...voice('com.apple.voice.compact.ja-JP.Kyoko'), name: 'Kyoko' };

  it.each(['ios', 'web'] as const)('never picks a robotic Eloquence voice over Kyoko (%s)', async (os) => {
    const t = load(os, [eddy, { ...voice('com.apple.eloquence.ja-JP.Flo'), name: 'Flo' }, kyoko]);
    await t.speech.speak(word('ねこ'));
    expect(t.call(0).options.voice).toBe(kyoko.identifier);
  });

  it('knows Eloquence voices by name when the browser gives no useful id', async () => {
    const t = load('web', [voice('Eddy (日文（日本）)'), voice('Grandma (日本語（日本）)'), voice('Kyoko')]);
    await t.speech.speak(word('ねこ'));
    expect(t.call(0).options.voice).toBe('Kyoko');
  });

  it('prefers a downloaded premium or enhanced voice, also in a browser that reports no quality', async () => {
    const premium = voice('com.apple.voice.premium.ja-JP.Kyoko');
    const t = load('web', [eddy, kyoko, premium]);
    await t.speech.speak(word('ねこ'));
    expect(t.call(0).options.voice).toBe(premium.identifier);
  });

  it('still speaks when Eloquence is all there is', async () => {
    const t = load('web', [eddy]);
    await t.speech.speak(word('ねこ'));
    expect(t.call(0).options.voice).toBe(eddy.identifier);
    expect(t.status()).toBe('ready');
  });
});

describe('waiting for speech to finish', () => {
  afterEach(() => jest.useRealTimers());

  // The next question waits for this, so the answer is heard to the end.
  it('resolves when the engine reports the end, not when speech starts', async () => {
    const t = load('ios', [voice('com.apple.voice.compact.ja-JP.Kyoko')], { finishes: false });
    let ended = false;
    const spoken = t.speech.speak(word('この服はちょっと安っぽく見える。')).then(() => (ended = true));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(t.speak).toHaveBeenCalledTimes(1);
    expect(ended).toBe(false);
    t.call(0).options.onDone();
    await spoken;
    expect(ended).toBe(true);
  });

  it('resolves when speech is stopped, replaced by a newer word, or impossible', async () => {
    const t = load('ios', [voice('com.apple.voice.compact.ja-JP.Kyoko')], { finishes: false });
    const first = t.speech.speak(word('いぬ'));
    const second = t.speech.speak(word('ねこ'));
    await first; // replaced before it started
    await new Promise((resolve) => setTimeout(resolve, 0));
    t.call(0).options.onStopped();
    await second;

    const silent = load('ios', [voice('com.apple.voice.compact.zh-TW.Meijia', 'zh-TW')], { finishes: false });
    await silent.speech.speak(word('日本')); // no Japanese voice: nothing to wait for
    expect(silent.speak).not.toHaveBeenCalled();
  });

  it('stops waiting after a while if the engine never reports the end', async () => {
    jest.useFakeTimers();
    const t = load('ios', [voice('com.apple.voice.compact.ja-JP.Kyoko')], { finishes: false });
    let ended = false;
    void t.speech.speak(word('ねこ')).then(() => (ended = true));
    await jest.advanceTimersByTimeAsync(2000);
    expect(t.speak).toHaveBeenCalledTimes(1);
    expect(ended).toBe(false);
    await jest.advanceTimersByTimeAsync(1000); // 2 s plus 0.4 s per character
    expect(ended).toBe(true);
  });
});

describe('speech on iOS', () => {
  it('uses the enhanced Japanese voice with the full locale', async () => {
    const t = load('ios', [voice('com.apple.voice.compact.ja-JP.Kyoko'), voice('com.apple.voice.enhanced.ja-JP.Kyoko', 'ja-JP', 'Enhanced')]);
    await t.speech.speak(word('さくら'), 0.75);
    expect(t.call(0).options).toMatchObject({ language: 'ja-JP', voice: 'com.apple.voice.enhanced.ja-JP.Kyoko', rate: 0.75 });
  });

  it('ignores engine errors: iOS voices are on the device', async () => {
    const t = load('ios', [voice('com.apple.voice.compact.ja-JP.Kyoko')]);
    await t.speech.speak(word('さくら'));
    t.call(0).options.onError(new Error());
    expect(t.speak).toHaveBeenCalledTimes(1);
    expect(t.status()).toBe('ready');
  });
});
