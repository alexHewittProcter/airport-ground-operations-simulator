import { defineConfig } from 'vite';

// Relative base so the build works on GitHub Pages project sites
// (https://USER.github.io/airport-ground-operations-simulator/).
export default defineConfig({
  base: './',
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 1200,
  },
});
