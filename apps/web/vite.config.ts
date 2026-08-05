import { resolve } from 'node:path';

import { defineConfig } from 'vite';

import { manifestWriterPlugin } from './manifest-writer-plugin.js';

const worldsDirectory = resolve(import.meta.dirname, '../../worlds');

export default defineConfig({
  publicDir: worldsDirectory,
  plugins: [manifestWriterPlugin(worldsDirectory)],
  build: {
    target: 'es2022',
  },
});
