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

await build({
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
