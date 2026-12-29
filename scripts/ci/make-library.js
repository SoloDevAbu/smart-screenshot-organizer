// Writes a large library for the scale test: many plain images, and every 40th a real screenshot.
// All have the size of a screenshot, so that they need as much memory.
const fs = require('node:fs');
const path = require('node:path');
const { crc32, deflateSync } = require('node:zlib');

const [target, total] = [process.argv[2], Number(process.argv[3])];
const media = path.join(__dirname, '../../.maestro/media');
const real = fs.readdirSync(media).map((name) => fs.readFileSync(path.join(media, name)));

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const [length, crc] = [Buffer.alloc(4), Buffer.alloc(4)];
  length.writeUInt32BE(data.length);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}
const END = chunk('IEND', Buffer.alloc(0));

/** The test screenshots' own mark, by which iPhones recognize a screenshot, with another date. */
const mark = (() => {
  const start = real[0].indexOf('eXIf') - 4;
  return real[0].subarray(start + 8, start + 8 + real[0].readUInt32BE(start));
})();
const dateAt = mark.indexOf(':', mark.indexOf('20')) - 4;
function markWith(time) {
  const data = Buffer.from(mark);
  data.write(time.toISOString().slice(0, 19).replaceAll('-', ':').replace('T', ' '), dateAt);
  return chunk('eXIf', data);
}
/** Puts the mark in front of the image data, and removes one that is already there. */
function withMark(image, time) {
  const old = image.indexOf('eXIf') - 4;
  const clean =
    old < 0
      ? image
      : Buffer.concat([image.subarray(0, old), image.subarray(old + 12 + image.readUInt32BE(old))]);
  const at = clean.indexOf('IDAT') - 4;
  return Buffer.concat([clean.subarray(0, at), markWith(time), clean.subarray(at)]);
}

/** A PNG of one grey, 720 x 1560. */
function plain(shade) {
  const header = Buffer.from([0, 0, 0x02, 0xd0, 0, 0, 0x06, 0x18, 8, 0, 0, 0, 0]);
  const rows = Buffer.alloc(1560 * 721, shade);
  for (let y = 0; y < 1560; y++) rows[y * 721] = 0;
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([signature, chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), END]);
}

const shades = Array.from({ length: 256 }, (_, shade) => plain(shade));

fs.mkdirSync(target, { recursive: true });
for (let i = 0; i < total; i++) {
  const image = i % 40 === 0 ? real[(i / 40) % real.length] : shades[i % 256];
  const time = new Date(Date.UTC(2026, 11, 1) - i * 3 * 3600 * 1000);
  // A comment makes every file different.
  const comment = chunk('tEXt', Buffer.from(`Comment\0image ${i}`));
  const file = path.join(target, `Screenshot_${String(i).padStart(5, '0')}.png`);
  const content = withMark(image, time);
  fs.writeFileSync(file, Buffer.concat([content.subarray(0, -END.length), comment, END]));
  fs.utimesSync(file, time, time);
}
