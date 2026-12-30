import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import globals from 'globals';

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // The Service Worker is a classic script running in ServiceWorkerGlobalScope.
    // It mentions `module` only behind a `typeof module !== 'undefined'` guard so tests can load it in Node.
    // TypeScript doesn't check this file, so no-undef catches misspelled globals.
    files: ['public/sw.js'],
    languageOptions: {
      sourceType: 'script',
      globals: {
        ...globals.serviceworker,
        module: 'readonly',
      },
    },
    rules: {
      'no-undef': 'error',
    },
  },
  globalIgnores([
    '.next/**',
    'out/**',
    'build/**',
    'coverage/**',
    'playwright-report/**',
    'test-results/**',
    'next-env.d.ts',
  ]),
]);
