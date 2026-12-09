// Vite plugin: writes dist/sw.js from scripts/sw.js after the build, with the list of files to
// cache for offline use and a version hash of their contents (so every deploy with changes
// updates it). Fonts are cached for the Latin subsets only; the browser never fetches the rest.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

/** @returns {import('vite').Plugin} */
export function serviceWorker() {
  let outDir = 'dist';
  let root = '.';
  return {
    name: 'lawu-sw',
    apply: 'build',
    configResolved(c) {
      root = c.root;
      outDir = resolve(c.root, c.build.outDir);
    },
    closeBundle() {
      /** @type {string[]} */
      const files = [];
      /** @param {string} dir */
      const walk = (dir) => {
        for (const f of readdirSync(dir)) {
          const p = join(dir, f);
          if (statSync(p).isDirectory()) walk(p);
          else files.push(relative(outDir, p).replace(/\\/g, '/'));
        }
      };
      walk(outDir);
      const keep = files
        .filter((f) => f !== 'sw.js' && !f.endsWith('.woff') && !f.endsWith('.map'))
        .filter((f) => !f.endsWith('.woff2') || /-latin-(ext-)?\d+-normal/.test(f))
        .sort();
      const hash = createHash('sha256');
      for (const f of keep) hash.update(f).update(readFileSync(join(outDir, f)));
      const list = ['./', ...keep.filter((f) => f !== 'index.html').map((f) => `./${f}`)];
      const src = readFileSync(resolve(root, 'scripts/sw.js'), 'utf8')
        .replace('__VERSION__', hash.digest('hex').slice(0, 12))
        .replace('__PRECACHE__', JSON.stringify(list, null, 2));
      writeFileSync(join(outDir, 'sw.js'), src);
    },
  };
}
