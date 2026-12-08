import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// Served from https://<user>.github.io/slu2026/
export default defineConfig({
  base: '/slu2026/',
  plugins: [svelte()],
});
