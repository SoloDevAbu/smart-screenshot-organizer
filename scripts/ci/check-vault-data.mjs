// Searches all files of the app for a screenshot that was moved into the vault.
// Usage: node check-vault-data.mjs <folder with the app's data> <the original image>
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

// Words in .maestro/media/Screenshot_20261224-181000.png, and words in one that was not moved.
const SECRETS = ['bookshop', 'cornerbooks', '48213'];
const CONTROL = 'lisbon';

const [folder, original] = process.argv.slice(2);
const image = readFileSync(original);
const middle = image.subarray(image.length >> 1, (image.length >> 1) + 48);
const files = readdirSync(folder, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name));

const leaks = [];
let hasControl = false;
let vaultItems = 0;
for (const file of files) {
  const bytes = readFileSync(file);
  // Without the zero bytes, text in UTF-16 reads the same as in UTF-8.
  const texts = [bytes, bytes.filter((byte) => byte !== 0)].map((part) =>
    part.toString('latin1').toLowerCase(),
  );
  const has = (word) => texts.some((text) => text.includes(word));
  const name = relative(folder, file);
  for (const secret of SECRETS) if (has(secret)) leaks.push(`${name} contains "${secret}"`);
  if (bytes.includes(middle)) leaks.push(`${name} contains the image`);
  hasControl ||= has(CONTROL);
  if (/vault\/items\/[0-9a-f]+$/.test(name)) vaultItems += 1;
}
console.log(`Searched ${files.length} files. The vault has ${vaultItems} item(s).`);
// Without these, finding nothing would prove nothing.
if (!hasControl) leaks.push(`The search is broken: no file contains "${CONTROL}"`);
if (vaultItems !== 1) leaks.push('The vault should have one item');
for (const leak of leaks) console.log(`::error::${leak}`);
process.exitCode = leaks.length > 0 ? 1 : 0;
