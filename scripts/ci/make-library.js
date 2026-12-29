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
  // A comment makes every file different.
  const comment = chunk('tEXt', Buffer.from(`Comment\0image ${i}`));
  const file = path.join(target, `Screenshot_${String(i).padStart(5, '0')}.png`);
  fs.writeFileSync(file, Buffer.concat([image.subarray(0, -END.length), comment, END]));
  const time = new Date(Date.UTC(2026, 11, 1) - i * 3 * 3600 * 1000);
  fs.utimesSync(file, time, time);
}
