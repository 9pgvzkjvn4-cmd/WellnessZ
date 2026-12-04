import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative, resolve } from 'node:path';

const outDir = resolve(__dirname, '../MediTwist.Api/wwwroot');
const repoRoot = resolve(__dirname, '../..');
const apiTarget = process.env.MT_API ?? 'https://localhost:5443';

/**
 * Writes /sw.js after the build: the service worker template with the list of app-shell files to
 * precache and a cache name derived from their content. Same origin only; no inline script.
 */
function serviceWorker(): Plugin {
  let out = outDir;
  return {
    name: 'meditwist-service-worker',
    apply: 'build',
    configResolved(config) {
      // Honour --outDir (the container build writes to /web).
      out = resolve(config.root, config.build.outDir);
    },
    writeBundle() {
      const files: string[] = [];
      const walk = (dir: string) => {
        for (const name of readdirSync(dir)) {
          const full = join(dir, name);
          if (statSync(full).isDirectory()) walk(full);
          else files.push('/' + relative(out, full).split('\\').join('/'));
        }
      };
      walk(out);
      const precache = files
        .filter(f => f !== '/sw.js' && !f.endsWith('.map') && !f.endsWith('.woff') && !f.endsWith('.png'))
        .sort();
      const hash = createHash('sha256');
      for (const f of precache) hash.update(f).update(readFileSync(join(out, f)));
      const template = readFileSync(resolve(__dirname, 'src/sw/sw-template.js'), 'utf8');
      const sw = template
        .replace('__CACHE_NAME__', 'meditwist-shell-' + hash.digest('hex').slice(0, 12))
        .replace('__PRECACHE__', JSON.stringify(['/', ...precache]));
      writeFileSync(join(out, 'sw.js'), sw);
    }
  };
}

export default defineConfig({
  plugins: [react(), serviceWorker()],
  build: {
    outDir,
    emptyOutDir: true,
    sourcemap: false,
    modulePreload: { polyfill: false },
    assetsInlineLimit: 0
  },
  server: {
    port: 5173,
    fs: { allow: [repoRoot] },
    proxy: {
      '/api': { target: apiTarget, secure: false, changeOrigin: true },
      '/sandbox': { target: apiTarget, secure: false, changeOrigin: true }
    }
  }
});
