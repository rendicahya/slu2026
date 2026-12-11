import { defineConfig, loadEnv } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { serviceWorker } from './scripts/sw-plugin.js';

// Served from an unlisted path, https://<user>.github.io/slu2026/<APP_PATH>/, where APP_PATH is a
// GitHub Actions secret and never in the repo; the site root shows only closed/index.html.
export default defineConfig(({ mode }) => ({
  base: loadEnv(mode, '.', 'APP_').APP_BASE || '/',
  plugins: [svelte(), serviceWorker()],
}));
