/**
 * Clips in the browser: kept in a cache of their own, which survives app updates (public/sw.js replaces its
 * cache with each version and leaves /audio/ alone).
 */
const CACHE = 'voice';
const urlOf = (name: string) => `/audio/${name}.mp3`;
const downloads = new Map<string, Promise<ArrayBuffer | null>>();
let playing: string | null = null;

/** Not available on plain http (a phone testing against a dev server). */
const openCache = async () => (typeof caches === 'undefined' ? null : caches.open(CACHE).catch(() => null));

function load(name: string): Promise<ArrayBuffer | null> {
  const running = downloads.get(name);
  if (running) return running;
  const download = (async () => {
    try {
      const cache = await openCache();
      const hit = await cache?.match(urlOf(name));
      if (hit) return await hit.arrayBuffer();
      const response = await fetch(urlOf(name));
      // A host that answers unknown addresses with the app's page must not have that stored as sound.
      if (!response.ok || !response.headers.get('content-type')?.startsWith('audio/')) return null;
      const copy = response.clone();
      const sound = await response.arrayBuffer();
      await cache?.put(urlOf(name), copy).catch(() => undefined); // storage full: play it anyway
      return sound;
    } catch {
      return null;
    }
  })().finally(() => downloads.delete(name));
  downloads.set(name, download);
  return download;
}

export async function saveClip(name: string): Promise<boolean> {
  const cache = await openCache();
  if (await cache?.match(urlOf(name))) return true;
  return (await load(name)) !== null;
}

/** A blob address: Safari asks for media in ranges, which cached responses can't answer. */
export async function openClip(name: string): Promise<string | null> {
  const sound = await load(name);
  if (!sound) return null;
  if (playing) URL.revokeObjectURL(playing);
  playing = URL.createObjectURL(new Blob([sound], { type: 'audio/mpeg' }));
  return playing;
}

export async function dropClip(name: string): Promise<void> {
  await (await openCache())?.delete(urlOf(name));
}
