import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { configDefaults, defineConfig } from 'vitest/config';

const fromRoot = (relativePath: string) => fileURLToPath(new URL(relativePath, import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      { find: /^@\//, replacement: `${fromRoot('./src')}/` },
      // `server-only` throws when imported outside a React Server environment, so tests get an empty module.
      { find: /^server-only$/, replacement: fromRoot('./tests/stubs/server-only.ts') },
    ],
  },
  test: {
    environment: 'jsdom',
    // Node 25+ has built-in localStorage and sessionStorage, which Vitest keeps instead of jsdom's. Node versions without the flag skip it.
    execArgv: process.allowedNodeEnvironmentFlags.has('--no-experimental-webstorage')
      ? ['--no-experimental-webstorage']
      : [],
    setupFiles: ['tests/setup.ts'],
    include: ['tests/**/*.test.{ts,tsx}'],
    exclude: [...configDefaults.exclude, 'tests/e2e/**'],
    passWithNoTests: true,
  },
});
