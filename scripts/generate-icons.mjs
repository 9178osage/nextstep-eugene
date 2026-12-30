import sharp from 'sharp';

const root = 'public/icons';
const background = '#1D4ED8';

for (const size of [192, 512]) {
  await sharp(`${root}/icon-${size}.svg`).flatten({ background }).png()
    .toFile(`${root}/icon-${size}.png`);
}
await sharp(`${root}/icon-512.svg`).resize(180).flatten({ background }).png()
  .toFile(`${root}/apple-touch-icon.png`);

// Leave 20% padding on each side of the maskable icon.
const inset = 103;
const size = 512 - 2 * inset;
await sharp(`${root}/icon-512.svg`).resize(size).flatten({ background })
  .extend({ top: inset, left: inset, bottom: inset, right: inset, background })
  .png().toFile(`${root}/icon-maskable-512.png`);
