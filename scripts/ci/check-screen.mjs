// Checks what Android tells a screen reader about the screen, with the sizes that are really there.
// Usage: node check-screen.mjs <name for messages> <file from uiautomator> <pixels per inch>
//        node check-screen.mjs --find <text> <file from uiautomator>   prints where to tap
import { readFileSync } from 'node:fs';

const APP = 'com.solodevabu.screenshotorganizer';
const MIN_TARGET = 48;

/** Android writes one element per tag, and uses no text or comments between them. */
function parse(xml) {
  const root = { children: [] };
  const open = [root];
  for (const [, isEnd, attributes, isEmpty] of xml.matchAll(
    /<(\/)?node\b((?:[^>"]|"[^"]*")*?)(\/)?>/g,
  )) {
    if (isEnd) {
      open.pop();
      continue;
    }
    const node = { children: [], parent: open.at(-1) };
    for (const [, key, value] of attributes.matchAll(/([\w-]+)="([^"]*)"/g)) node[key] = value;
    const [left, top, right, bottom] = node.bounds.match(/-?\d+/g).map(Number);
    Object.assign(node, { left, top, right, bottom });
    open.at(-1).children.push(node);
    if (!isEmpty) open.push(node);
  }
  return root;
}

const list = (node) => [node, ...node.children.flatMap(list)];
/** As screen readers do: the element's own words, or else those of what is inside it. */
const nameOf = (node) =>
  node['content-desc'] || node.text || node.children.map(nameOf).filter(Boolean).join(' ');

const args = process.argv.slice(2);
const isSearch = args[0] === '--find';
const [name, file, density] = isSearch ? args.slice(1) : args;
const nodes = list(parse(readFileSync(file, 'utf8'))).slice(1);

if (isSearch) {
  const found = nodes.find((node) => nameOf(node) === name && node.clickable === 'true');
  if (!found) {
    const names = nodes.filter((node) => node.clickable === 'true').map(nameOf);
    throw new Error(`"${name}" is not on the screen, only: ${names.join(' | ')}`);
  }
  console.log(`${(found.left + found.right) >> 1} ${(found.top + found.bottom) >> 1}`);
} else {
  const own = nodes.filter((node) => node.package === APP);
  const targets = own.filter((node) => node.clickable === 'true' && node.enabled === 'true');
  const problems = [];
  for (const node of targets) {
    const label = nameOf(node);
    const place = `${node.class} ${node['resource-id']} at ${node.bounds}`;
    if (!label) problems.push(`${place} has no name`);
    // What is scrolled partly out of view is larger than it seems.
    let [isWidthCut, isHeightCut] = [false, false];
    for (let frame = node.parent; frame.parent; frame = frame.parent) {
      if (frame.scrollable !== 'true') continue;
      if (frame.class.includes('Horizontal')) {
        isWidthCut ||= node.left <= frame.left || node.right >= frame.right;
      } else {
        isHeightCut ||= node.top <= frame.top || node.bottom >= frame.bottom;
      }
    }
    const [width, height] = [node.right - node.left, node.bottom - node.top].map((pixels) =>
      Math.round((pixels * 160) / Number(density)),
    );
    if ((!isWidthCut && width < MIN_TARGET) || (!isHeightCut && height < MIN_TARGET)) {
      problems.push(`"${label || place}" is ${width} × ${height}, and fingers need ${MIN_TARGET}`);
    }
  }
  // Otherwise a crashed app would pass.
  if (targets.length === 0) problems.push('nothing to tap was found');
  console.log(`${name}: ${targets.length} things to tap, ${problems.length} problems`);
  for (const problem of problems) console.log(`::error::On the screen "${name}": ${problem}`);
  process.exitCode = problems.length > 0 ? 1 : 0;
}
