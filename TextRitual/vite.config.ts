import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 8891,
  },
  build: {
    target: 'esnext',
  },
});
