import { defineConfig } from 'vite';
import { resolve } from 'path';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';
import worldsApiPlugin from './server/worldsApi.js';

const __dirname = import.meta.dirname;
const WORLDS_DIR = process.env.WORLDS_DIR || resolve(__dirname, 'worlds');
const BASE_DIR = resolve(WORLDS_DIR, '_base');
const DATA_DIR = resolve(__dirname, 'data');

export default defineConfig({
  root: __dirname,
  publicDir: false,
  plugins: [
    tailwindcss(),
    vue(),
    worldsApiPlugin(WORLDS_DIR, BASE_DIR, DATA_DIR),
  ],
  server: {
    host: '0.0.0.0',
    port: 8070,
    allowedHosts: true,
    watch: {
      // worlds/ is read through the API, never imported: no need to watch its ~10k files.
      ignored: ['**/src-tauri/**', '**/worlds/**'],
    },
  },
  define: {
    'process.env': {}
  },
  build: {
    outDir: resolve(__dirname, 'dist'),
    assetsInlineLimit: 0,
    minify: true,
  },
  clearScreen: false,
  test: {
    // worlds/ links to the world repos: their own tests (worlds/<id>/*.test.js) are run by character's Jest, with
    // its aliases (character docs/world-repos.md), not here.
    // (vitest runs through npx, not installed here: its default excludes are spelled out.)
    exclude: ['**/node_modules/**', '**/dist/**', 'worlds/**'],
  },
});
