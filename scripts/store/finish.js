// Turns the pictures of one device into files that the stores accept, and prints them into the log.
// Usage: finish.js <device> <folder with PNG files> <width>x<height>
// The stores refuse transparency, which JPEG does not have.
const fs = require('node:fs');
const path = require('node:path');
const jimp = require('jimp-compact');

const [device, source, size] = process.argv.slice(2);
const target = path.join(__dirname, '../../build/store', device);

async function main() {
  const names = fs
    .readdirSync(source, { recursive: true })
    .filter((name) => /^\d-[a-z]+\.png$/.test(path.basename(name)));
  if (names.length !== 7) throw new Error(`Expected 7 pictures, found: ${names.join(', ')}`);
  fs.mkdirSync(target, { recursive: true });
  for (const name of names.sort()) {
    const image = await jimp.read(path.join(source, name));
    const found = `${image.bitmap.width}x${image.bitmap.height}`;
    if (found !== size) throw new Error(`${name} is ${found}, but the store needs ${size}`);
    const jpeg = await image.quality(92).getBufferAsync(jimp.MIME_JPEG);
    const file = `${path.basename(name, '.png')}.jpg`;
    fs.writeFileSync(path.join(target, file), jpeg);
    const lines = jpeg.toString('base64').match(/.{1,4000}/g);
    console.log(['::group::image ' + device + '/' + file, ...lines, '::endgroup::'].join('\n'));
  }
}
main().catch((error) => {
  console.error(error);
  process.exit(1);
});
