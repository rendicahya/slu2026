import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { serviceWorker } from './scripts/sw-plugin.js';

// Served from https://<user>.github.io/slu2026/
export default defineConfig({
  base: '/slu2026/',
  plugins: [svelte(), serviceWorker()],
});
