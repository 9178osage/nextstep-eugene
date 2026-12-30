import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { expect, it } from 'vitest';
import manifest from '../../public/manifest.json';

it('installs a standalone app with the same icons and theme as the shell', async () => {
  expect(manifest).toMatchObject({
    name: 'NextStep Eugene', short_name: 'NextStep', display: 'standalone',
    start_url: '/', theme_color: '#1D4ED8', background_color: '#F8FAFC',
  });
  for (const size of [192, 512]) {
    for (const ext of ['svg', 'png']) {
      expect(manifest.icons).toContainEqual(expect.objectContaining({
        src: `/icons/icon-${size}.${ext}`, sizes: `${size}x${size}`,
      }));
    }
  }
  expect(manifest.icons).toContainEqual(expect.objectContaining({ purpose: 'maskable', sizes: '512x512' }));
  for (const icon of manifest.icons) {
    const size = parseInt(icon.sizes, 10);
    expect(await sharp('public' + icon.src).metadata()).toMatchObject({ width: size, height: size });
  }
  expect(await sharp('public/icons/apple-touch-icon.png').metadata())
    .toMatchObject({ width: 180, height: 180, hasAlpha: false });
  expect(readFileSync('src/app/layout.tsx', 'utf8')).toContain('/icons/apple-touch-icon.png');
});
