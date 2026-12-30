import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import fc from 'fast-check';
import { afterEach } from 'vitest';

// Minimum number of runs for every property test. Tests that need more pass their own numRuns.
fc.configureGlobal({ numRuns: 100 });

// Vitest globals are off, so Testing Library can't register its automatic cleanup.
afterEach(() => {
  cleanup();
});
