import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { serviceWorker } from './scripts/sw-plugin.js';

// Served from an unlisted path, https://<user>.github.io/slu2026/ah0s9d8fh7089as0d9f8/; the site root
// shows only the "closed" page (closed/index.html).
export default defineConfig({
  base: '/slu2026/ah0s9d8fh7089as0d9f8/',
  plugins: [svelte(), serviceWorker()],
});
