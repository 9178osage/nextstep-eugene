import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const keys = ['ADMIN_PASSCODE', 'SUPABASE_SECRET_KEY'];
const values = keys.map((key) => process.env[key]).filter(Boolean);
if (!values.length) {
  console.error('Provide a test value for ADMIN_PASSCODE or SUPABASE_SECRET_KEY to scan the build.');
  process.exit(1);
}

let scanned = 0;
async function scan(folder) {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) await scan(path);
    else if (entry.isFile()) {
      const data = await readFile(path);
      scanned++;
      if (values.some((value) => data.includes(value) || data.includes(JSON.stringify(value).slice(1, -1)))) {
        console.error('A server credential was found in a build artifact. Do not deploy.');
        process.exit(1);
      }
    }
  }
}
try {
  await scan('.next/static');
  await scan('.next/server');
  if (!scanned) throw new Error();
  console.log(`Checked ${scanned} build files. No matching credentials found.`);
} catch {
  console.error('Could not read the production build. Run npm run build first.');
  process.exitCode = 1;
}
