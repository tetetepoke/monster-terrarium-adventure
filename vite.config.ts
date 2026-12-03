import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
let revision = 'local';
try {
  revision = execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { cwd: new URL('.', import.meta.url), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
} catch { /* built without Git metadata */ }

export default defineConfig({
  base: './',
  plugins: [{ name: 'build-version', transformIndexHtml: (html) => html.replace('__BUILD_VERSION__', `v${version} · ${revision}`) }],
  build: { target: 'safari15', rollupOptions: { output: { manualChunks: { three: ['three'] } } } },
  server: { host: true },
});
