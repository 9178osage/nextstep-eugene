// Node CLI only. Read credentials at runtime and never print them or the upstream body.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { supabaseOrigin } from '../src/lib/config';
import { toResourceWrite } from '../src/lib/rowMapping';
import { restRequest } from '../src/lib/supabaseRest';
import { sanitizeResources } from '../src/lib/validation';

export async function seedSupabase(
  env: NodeJS.ProcessEnv = process.env,
): Promise<number> {
  const url = supabaseOrigin(env.NEXT_PUBLIC_SUPABASE_URL, env.NODE_ENV === 'production');
  const key = env.SUPABASE_SECRET_KEY?.trim();
  if (!key) throw new Error('Set SUPABASE_SECRET_KEY in .env.local.');

  const data = JSON.parse(await readFile('src/data/resources.json', 'utf8'));
  if (!Array.isArray(data?.resources) || !data.resources.length) {
    throw new Error('No places found in resources.json.');
  }
  const { valid, invalid } = sanitizeResources(data.resources);
  if (invalid.length || new Set(valid.map(({ id }) => id)).size !== valid.length) {
    throw new Error('Check resources.json for invalid places or repeated IDs.');
  }
  const response = await restRequest(url, key, '/rest/v1/resources?on_conflict=id', {
    method: 'POST',
    redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify(valid.map(toResourceWrite)),
  }).catch(() => { throw new Error('Could not connect to Supabase. Check your settings.'); });
  if (!response.ok) throw new Error(`Supabase rejected the import (HTTP ${response.status}).`);
  return valid.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  seedSupabase().then(
    (count) => console.log(`Imported ${count} places.`),
    (error: Error) => {
      console.error(error.message);
      process.exitCode = 1;
    },
  );
}
