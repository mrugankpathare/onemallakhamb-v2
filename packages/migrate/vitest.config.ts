import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  resolve: { alias: { '@onemallakhamb/scoring': fileURLToPath(new URL('../scoring/src/index.ts', import.meta.url)) } },
});
