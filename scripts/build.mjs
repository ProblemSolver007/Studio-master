// Construiește renderer/bundle.js din src/ (cu esbuild).
import { build } from 'esbuild';
import { copyFileSync, existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const lameSrc = join(root, 'renderer/vendor/lame.min.js');
const lameTxt = join(root, 'src/audio/lame.txt');
if (existsSync(lameSrc)) copyFileSync(lameSrc, lameTxt);
else writeFileSync(lameTxt, '');

// 1.50: firul de fundal al efectelor, împachetat întâi și pus ca text în bundle.js (pornit dintr-un Blob, ca MP3-ul)
const fxw = await build({
  entryPoints: [join(root, 'src/audio/fx/worker.js')],
  bundle: true,
  format: 'iife',
  target: ['chrome120'],
  write: false,
  loader: { '.txt': 'text' },
  minify: true,
  legalComments: 'none',
  logLevel: 'warning',
});
const fxWorkerCode = fxw.outputFiles[0].text;
const fxWorkerPlugin = {
  name: 'fxworker',
  setup(b) {
    b.onResolve({ filter: /^fxworker:code$/ }, () => ({ path: 'fxworker', namespace: 'fxworker' }));
    b.onLoad({ filter: /.*/, namespace: 'fxworker' }, () => ({ contents: fxWorkerCode, loader: 'text' }));
  },
};

await build({
  plugins: [fxWorkerPlugin],
  entryPoints: [join(root, 'src/app.js')],
  bundle: true,
  format: 'iife',
  target: ['chrome120'],
  outfile: join(root, 'renderer/bundle.js'),
  loader: { '.txt': 'text' },
  minify: process.argv.includes('--minify'),
  sourcemap: false,
  legalComments: 'inline',
  logLevel: 'info',
});
