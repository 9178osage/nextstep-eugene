import { randomUUID } from 'node:crypto';
import { defineConfig } from '@playwright/test';

// Use an ephemeral passcode in a separate server, never a real project credential.
process.env.NSE_E2E_CODE ??= randomUUID();
const baseURL = 'http://127.0.0.1:3197';

export default defineConfig({
  testDir: './tests/e2e',
  workers: 2,
  use: { baseURL, viewport: { width: 390, height: 844 } },
  webServer: {
    command: 'npm start -- --hostname 127.0.0.1 --port 3197',
    url: baseURL,
    reuseExistingServer: false,
    env: {
      ADMIN_PASSCODE: process.env.NSE_E2E_CODE,
      NEXT_PUBLIC_SUPABASE_URL: '',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: '',
      SUPABASE_SECRET_KEY: '',
    },
  },
});
