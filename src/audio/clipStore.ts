import { Directory, File, Paths } from 'expo-file-system';

/**
 * Clips on the phone: downloaded from the website once, then kept. The cache folder is left out of Android's
 * backup, which would otherwise outgrow its size limit and stop backing up the learner's progress.
 */
const HOST = 'https://sukima-nihongo.vercel.app';

const folder = new Directory(Paths.cache, 'voice');
const fileOf = (name: string) => new File(folder, `${name}.mp3`);
const downloads = new Map<string, Promise<boolean>>();

/** Makes sure a clip is stored. False when it can't be downloaded. */
export function saveClip(name: string): Promise<boolean> {
  const running = downloads.get(name);
  if (running) return running;
  const download = (async () => {
    try {
      const file = fileOf(name);
      if (file.exists) return true;
      folder.create({ intermediates: true, idempotent: true });
      // Under another name until it is complete, so a lost connection never leaves half a clip behind.
      const part = new File(folder, `${name}.part`);
      await File.downloadFileAsync(`${HOST}/audio/${name}.mp3`, part, { idempotent: true });
      await part.move(file);
      return true;
    } catch {
      return false;
    }
  })().finally(() => downloads.delete(name));
  downloads.set(name, download);
  return download;
}

/** Where to play a clip from, downloading it first if needed, or null when it can't be had. */
export async function openClip(name: string): Promise<string | null> {
  return (await saveClip(name)) ? fileOf(name).uri : null;
}

/** Deletes a clip that turned out to be unplayable, so it is downloaded again next time. */
export async function dropClip(name: string): Promise<void> {
  try {
    fileOf(name).delete();
  } catch {
    // Already gone.
  }
}
