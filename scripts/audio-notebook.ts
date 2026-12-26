/** Turns scripts/audio-colab.py into a Google Colab notebook that carries its own work list. */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** xz + base85, which Python's standard library reads back; 12 MB of queries become well under 1 MB. */
function pack(text: string): string {
  const code = [
    'import base64, lzma, sys',
    'sys.stdout.write(base64.b85encode(lzma.compress(sys.stdin.buffer.read(), preset=9)).decode())',
  ].join('\n');
  return execFileSync('python', ['-I', '-c', code], { input: text, maxBuffer: 1 << 28 }).toString();
}

export function notebook(jobs: readonly string[]): string {
  const source = readFileSync(join(__dirname, 'audio-colab.py'), 'utf8').replace(/\r/g, '');
  const cells = source
    .split(/^# %%/m)
    .slice(1)
    .map((cell) => {
      const markdown = cell.startsWith(' [markdown]');
      const body = cell.replace(/^.*\n/, '').trim();
      const text = markdown ? body.replace(/^# ?/gm, '') : body.replace('@@JOBS@@', () => pack(jobs.join('\n')));
      const lines = text.split('\n').map((line, i, all) => (i < all.length - 1 ? `${line}\n` : line));
      return markdown
        ? { cell_type: 'markdown', metadata: {}, source: lines }
        : { cell_type: 'code', metadata: {}, execution_count: null, outputs: [], source: lines };
    });
  return JSON.stringify({
    nbformat: 4,
    nbformat_minor: 0,
    metadata: {
      accelerator: 'GPU',
      colab: { name: 'sukima-clips.ipynb', gpuType: 'T4' },
      kernelspec: { name: 'python3', display_name: 'Python 3' },
    },
    cells,
  });
}
