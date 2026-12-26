/**
 * Records everything the app says with a natural voice (AivisSpeech, voice "morioki"; see content/README.md).
 *
 *   npm run build:audio check    asks a local AivisSpeech engine how it would read every text that has no clip
 *                                yet, corrects wrong readings, and writes the work list and a Colab notebook
 *   npm run build:audio record   makes the recordings with the local engine instead of Colab: several seconds
 *                                each without a suitable graphics card, so meant for a few new texts
 *   npm run build:audio encode   turns the recordings into public/audio/*.mp3 and lists them in
 *                                src/content/data/audio.json
 *
 * Work files are in content/.cache/audio; unpack the notebook's sukima-clips.zip into its raw folder. A clip
 * that exists is kept; delete it (and its recording) to have it made again.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';

import { ALL_ITEMS } from '../src/content';
import { parseRuby, rubyBase, rubyReading } from '../src/content/text';
import { allSpeech, clipKey } from '../src/engine/spoken';

import { distance, expectedSounds, polish, sounds } from './audio-text';
import { notebook } from './audio-notebook';

const ROOT = join(__dirname, '..');
const WORK = join(ROOT, 'content', '.cache', 'audio');
const RAW = join(WORK, 'raw');
const CLIPS = join(ROOT, 'public', 'audio');
const FIXES = join(ROOT, 'content', 'audio', 'pronunciation.tsv');
const MANIFEST = join(ROOT, 'src', 'content', 'data', 'audio.json');
const ENGINE = process.env.AIVIS_URL ?? 'http://127.0.0.1:10101';

export const VOICE = 'morioki';
const RATE = 24000;

interface Phrase {
  moras: { text: string }[];
  accent: number;
}
interface Query {
  accent_phrases: Phrase[];
  kana: string;
  [option: string]: unknown;
}

/** Every distinct text, easiest items first. */
function texts(): Map<string, string> {
  const all = new Map<string, string>();
  const byKey = new Map<string, string>();
  for (const item of [...ALL_ITEMS].sort((a, b) => a.d - b.d)) {
    for (const { ruby } of allSpeech(item)) {
      if (all.has(ruby)) continue;
      const key = clipKey(ruby);
      if (byKey.has(key)) throw new Error(`same clip name for ${byKey.get(key)} and ${ruby}`);
      byKey.set(key, ruby);
      all.set(ruby, item.id);
    }
  }
  return all;
}

/** Clip files by key; a name is the key plus three characters that change with the recording. */
function existingClips(): Map<string, string> {
  if (!existsSync(CLIPS)) return new Map();
  return new Map(
    readdirSync(CLIPS)
      .filter((f) => f.endsWith('.mp3'))
      .map((f) => [f.slice(0, 8), f.slice(0, -4)]),
  );
}

/** Pronunciations set by hand: ruby text → accent notation (ハ'シ = drop after ハ, / between phrases). */
function fixes(): Map<string, string> {
  if (!existsSync(FIXES)) return new Map();
  return new Map(
    readFileSync(FIXES, 'utf8')
      .split(/\r?\n/)
      .filter((line) => line.trim() && !line.startsWith('#'))
      .map((line) => line.split('\t').map((c) => c.trim()) as [string, string]),
  );
}

async function post<T>(path: string, params: Record<string, string>): Promise<T> {
  const res = await fetch(`${ENGINE}${path}?${new URLSearchParams(params)}`, { method: 'POST' });
  if (!res.ok) throw new Error(`${path} ${JSON.stringify(params)}: ${res.status} ${await res.text()}`);
  return res.json() as Promise<T>;
}

/** もう meaning "already" drops after モ; the engine's dictionary only has the flat もう of もう一度, もう少し. */
function fixMou(ruby: string, query: Query): Query {
  if (/もう(?!\{?(一|少|ひと|いち|すこ|ちょっと|[0-9０-９]|二|三))/.test(ruby)) {
    for (const p of query.accent_phrases) {
      if (p.moras.length === 2 && p.moras.map((m) => m.text).join('') === 'モオ') p.accent = 1;
    }
  }
  return query;
}

async function speakerId(): Promise<string> {
  const speakers = (await (await fetch(`${ENGINE}/speakers`)).json()) as { name: string; styles: { id: number }[] }[];
  const found = speakers.find((s) => s.name === VOICE);
  if (!found) throw new Error(`The engine at ${ENGINE} has no voice called ${VOICE}`);
  return String(found.styles[0].id);
}

const heard = (q: Query) => sounds(q.accent_phrases.flatMap((p) => p.moras.map((m) => m.text)).join(''));

/** How the engine will read a text, corrected with the known reading where the engine guessed another one. */
async function read(ruby: string, fix: string | undefined, speaker: string) {
  const ask = (text: string) => post<Query>('/audio_query', { text, speaker });
  const written = await ask(rubyBase(ruby));
  if (fix) {
    const accent_phrases = await post<Phrase[]>('/accent_phrases', { text: fix, speaker, is_kana: 'true' });
    return { query: { ...written, accent_phrases }, ok: true, changed: 'by hand' };
  }
  const expected = expectedSounds(ruby);
  if (expected.test(heard(written))) return { query: written, ok: true, changed: '' };

  // Spell out one word after another in kana, keeping each change that brings the reading closer.
  const parts = parseRuby(ruby);
  const target = expected.source.replace(/\[.(.)\]/g, '$1').replace(/[$^]|\.\+/g, '');
  const spelled = parts.map(() => false);
  const text = () => parts.map((p, i) => (spelled[i] ? p.ruby : p.text)).join('');
  let best = written;
  let bestDistance = distance(heard(best), target);
  for (let i = 0; i < parts.length && !expected.test(heard(best)); i++) {
    if (!parts[i].ruby) continue;
    spelled[i] = true;
    const tried = await ask(text());
    const d = distance(heard(tried), target);
    if (d < bestDistance || expected.test(heard(tried))) [best, bestDistance] = [tried, d];
    else spelled[i] = false;
  }
  // The kanji still tell the voice how to phrase the sentence.
  return { query: { ...best, kana: rubyBase(ruby) }, ok: expected.test(heard(best)), changed: text() };
}

async function inParallel<T>(items: readonly T[], width: number, run: (item: T, index: number) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: width }, async () => {
      while (next < items.length) {
        const i = next++;
        await run(items[i], i);
      }
    }),
  );
}

const accents = (q: Query) => q.accent_phrases.map((p) => p.moras.map((m) => m.text).join('') + p.accent).join(' ');

/** Ruby text → report line, job and how it was changed, from the last run. */
function checkedBefore(): Map<string, string[]> {
  if (!existsSync(join(WORK, 'report.tsv'))) return new Map();
  const jobs = new Map(
    readFileSync(join(WORK, 'jobs.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => [(JSON.parse(line) as { key: string }).key, line]),
  );
  const known = new Map<string, string[]>();
  for (const line of readFileSync(join(WORK, 'report.tsv'), 'utf8').split('\n')) {
    const [, , ruby, , changed] = line.split('\t');
    const job = ruby && jobs.get(clipKey(ruby));
    if (job) known.set(ruby, [line, job, changed]);
  }
  return known;
}

async function check() {
  const have = existingClips();
  const hand = fixes();
  const all = texts();
  for (const ruby of hand.keys()) if (!all.has(ruby)) console.warn(`pronunciation.tsv: nothing in the app says ${ruby}`);
  const todo = [...all].filter(([ruby]) => !have.has(clipKey(ruby)));
  const speaker = await speakerId();
  const jobs: string[] = [];
  const report: string[] = [];
  let wrong = 0;
  let done = 0;
  // Readings checked before are kept, unless they were set by hand (or `check all` asks for everything again).
  const before = process.argv[3] === 'all' ? new Map<string, string[]>() : checkedBefore();
  await inParallel(todo, 4, async ([ruby, id], i) => {
    const known = before.get(ruby);
    if (known && !hand.has(ruby) && known[2] !== 'by hand') {
      [report[i], jobs[i]] = known;
      return;
    }
    const { query, ok, changed } = await read(ruby, hand.get(ruby), speaker);
    fixMou(ruby, query);
    if (++done % 1000 === 0) console.log(`${done} / ${todo.length}`);
    if (!ok) wrong++;
    report[i] = [ok ? (changed ? 'changed' : 'ok') : 'WRONG', id, ruby, accents(query), changed].join('\t');
    Object.assign(query, { prePhonemeLength: 0.1, postPhonemeLength: 0.15, outputSamplingRate: RATE, outputStereo: false });
    if (ok) jobs[i] = JSON.stringify({ key: clipKey(ruby), query });
  });
  mkdirSync(WORK, { recursive: true });
  const lines = jobs.filter(Boolean);
  writeFileSync(join(WORK, 'report.tsv'), report.join('\n') + '\n');
  writeFileSync(join(WORK, 'jobs.jsonl'), lines.join('\n') + '\n');
  writeFileSync(join(WORK, 'make-clips.ipynb'), notebook(lines));
  const count = (kind: string) => report.filter((r) => r.startsWith(kind)).length;
  console.log(`${all.size} texts, ${have.size} clips exist, ${lines.length} to record.`);
  console.log(`Readings: ${count('ok')} right, ${count('changed')} corrected, ${wrong} still wrong (left out; see report.tsv).`);
}

function ffmpeg(args: string[], input: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args], { stdio: ['pipe', 'pipe', 'inherit'] });
    const out: Buffer[] = [];
    child.stdout.on('data', (d: Buffer) => out.push(d));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`ffmpeg: ${code}`))));
    child.stdin.end(input);
  });
}

async function record() {
  mkdirSync(RAW, { recursive: true });
  const speaker = await speakerId();
  const jobs = readFileSync(join(WORK, 'jobs.jsonl'), 'utf8').split('\n').filter(Boolean);
  let made = 0;
  for (const line of jobs) {
    const { key, query } = JSON.parse(line) as { key: string; query: Query };
    const file = join(RAW, `${key}.ogg`);
    if (existsSync(file)) continue;
    const res = await fetch(`${ENGINE}/synthesis?speaker=${speaker}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(query),
    });
    if (!res.ok) throw new Error(`${query.kana}: ${res.status} ${await res.text()}`);
    const wav = Buffer.from(await res.arrayBuffer());
    writeFileSync(`${file}.part`, await ffmpeg(['-i', 'pipe:0', '-c:a', 'libopus', '-b:a', '64k', '-f', 'ogg', 'pipe:1'], wav));
    renameSync(`${file}.part`, file);
    if (++made % 50 === 0) console.log(`${made} made, now at ${query.kana}`);
  }
  console.log(`${made} recordings made.`);
}

async function encode() {
  mkdirSync(CLIPS, { recursive: true });
  const have = existingClips();
  const wanted = new Map([...texts().keys()].map((ruby) => [clipKey(ruby), ruby]));
  const raw = existsSync(RAW) ? readdirSync(RAW).filter((f) => f.endsWith('.ogg')) : [];
  const todo = raw.filter((f) => wanted.has(f.slice(0, 8)) && !have.has(f.slice(0, 8)));
  const problems: string[] = [];
  await inParallel(todo, Math.max(2, availableParallelism() - 2), async (file) => {
    const key = file.slice(0, 8);
    const pcm = await ffmpeg(['-i', 'pipe:0', '-f', 's16le', '-ar', String(RATE), '-ac', '1', 'pipe:1'], readFileSync(join(RAW, file)));
    const clip = polish(new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.length)), RATE);
    const seconds = clip.length / RATE;
    // Speech runs at about 0.1 to 0.2 s per kana; far off that, something was dropped or added.
    const kana = [...sounds(rubyReading(wanted.get(key)!))].length || 1;
    if (seconds < 0.1 + kana * 0.05 || seconds > 0.9 + kana * 0.3) problems.push(`${wanted.get(key)} ${seconds.toFixed(2)} s (${file})`);
    if (clip.length === 0) return;
    const mp3 = await ffmpeg(
      ['-f', 's16le', '-ar', String(RATE), '-ac', '1', '-i', 'pipe:0', '-c:a', 'libmp3lame', '-b:a', '40k', '-id3v2_version', '0', '-f', 'mp3', 'pipe:1'],
      Buffer.from(clip.buffer, clip.byteOffset, clip.byteLength),
    );
    const tag = parseInt(createHash('sha256').update(mp3).digest('hex').slice(0, 8), 16) % 36 ** 3;
    writeFileSync(join(CLIPS, `${key}${tag.toString(36).padStart(3, '0')}.mp3`), mp3);
  });
  if (problems.length) console.warn(`Odd lengths, listen to these:\n  ${problems.join('\n  ')}`);

  const clips = existingClips();
  for (const [key, name] of clips) {
    if (wanted.has(key)) continue;
    rmSync(join(CLIPS, `${name}.mp3`)); // nothing says this any more
    clips.delete(key);
  }
  writeFileSync(MANIFEST, JSON.stringify({ voice: VOICE, clips: [...clips.values()].sort().join('') }) + '\n');
  console.log(`${todo.length} clips made; ${clips.size} of ${wanted.size} texts have one.`);
}

const command = { check, record, encode }[process.argv[2] ?? ''];
if (!command) {
  console.error('Usage: npm run build:audio check | record | encode');
  process.exit(1);
}
command().catch((e) => {
  console.error(e);
  process.exit(1);
});
