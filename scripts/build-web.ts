// Bundles the dashboard into dist/web: index.html + app.js, ready to publish as a private page.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, 'dist/web');
mkdirSync(out, { recursive: true });

await build({
  entryPoints: [resolve(root, 'src/web/main.tsx')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2022',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  outfile: resolve(out, 'app.js'),
  logLevel: 'info',
});
copyFileSync(resolve(root, 'src/web/index.html'), resolve(out, 'index.html'));
console.log(`Built ${out}`);
