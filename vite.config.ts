import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { privateSongs, songs } from './tools/private-songs.mjs';

// The build is one self-contained page plus the songs beside it.
export default defineConfig({
  base: './',
  plugins: [viteSingleFile({ removeViteModuleLoader: true }), privateSongs()],
  define: { __PACK__: JSON.stringify(songs) },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000, assetsInlineLimit: 100_000_000 },
  worker: { format: 'es' },
});
