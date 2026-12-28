import type { Found } from './links';
import { collapse } from './text';

const STATES =
  'andhra pradesh|arunachal pradesh|assam|bihar|chhattisgarh|goa|gujarat|haryana|himachal pradesh|jharkhand|karnataka|kerala|madhya pradesh|maharashtra|manipur|meghalaya|mizoram|nagaland|odisha|punjab|rajasthan|sikkim|tamil nadu|telangana|tripura|uttar pradesh|uttarakhand|west bengal|delhi|new delhi|chandigarh|puducherry|jammu|kashmir|india';
const US_STATES =
  'A[KLRZ]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY]';

/** Lines that end an address: a postal code together with something that shows it is one. */
const POSTAL = [
  // The city comes before an Indian PIN code: "Bengaluru 560038", "Mumbai - 400 001".
  new RegExp(
    `(?:\\b(?:${STATES}|pin(?: ?code)?)\\b|[a-z]{4,},? ?-)[ ,.:-]*[1-9]\\d{2} ?\\d{3}\\b(?!\\d)`,
    'i',
  ),
  new RegExp(`\\b[1-9]\\d{2} ?\\d{3}\\b[ ,.-]*(?:${STATES})\\b`, 'i'),
  new RegExp(`\\b[A-Z][A-Za-z. ]+,? (?:${US_STATES}) \\d{5}(?:-\\d{4})?\\b`),
  /\b[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2}\b/,
];
const LOOSE_PIN = /\b[A-Z][a-z]{3,},? [1-9]\d{5}\b/;

const STREET =
  /\b(?:street|st|road|rd|avenue|ave|lane|ln|boulevard|blvd|drive|dr|court|plaza|square|highway|hwy|nagar|colony|sector|block|floor|flat|plot|marg|layout|phase|cross|main|society|apartments?|apt|suite|tower|bldg|building|house|chowk|bazaar|near|opp|opposite|behind|village|dist|district|taluk|post)\b/i;
const ROAD_NAMES =
  'street|st|road|rd|avenue|ave|lane|ln|boulevard|blvd|drive|dr|marg|nagar|colony|layout|chowk|highway|hwy|plaza|square';
/** "road" as "Road" and "ROAD", since a name is never written in small letters. */
const asNames = (words: string) =>
  words
    .split('|')
    .flatMap((word) => [`${word[0]?.toUpperCase()}${word.slice(1)}`, word.toUpperCase()])
    .join('|');
/** A house number followed by a street name is an address even without a postal code. */
const HOUSE_AND_STREET = new RegExp(
  `(?:^|[:,] ?)((?:(?:${asNames('no|flat|plot|house|shop')}|#)[ .:]*)*#?\\d{1,5}(?:[/-]?[A-Z0-9]{1,4})?,? ` +
    `(?:[\\p{Lu}\\d][\\p{L}\\d.'-]*,? ){1,6}?(?:${asNames(ROAD_NAMES)})\\b\\.?(?:,[\\p{L}\\d ,.'-]{3,60})?)`,
  'u',
);
/** "15 GB Google Drive" and "20 Min Drive". */
const AMOUNT_OR_DRIVE =
  /^\d+ ?(?:min(?:ute)?s?|h(?:ou)?rs?|days?|k?m|kms|mi(?:les?)?|[kmgt]b|bhk|bed(?:room)?s?|x|%)\b|\b(?:google|usb|hard|flash|pen|disk|one|test) drive\b/i;
/** Six digits after these are not a postal code. */
const SECRET = /\b(?:otp|password|passcode|(?<!pin ?)code|order|ref|txn|id)\b/i;
/** What is left of "Phone 98765 43210" after the number was taken out. */
const DANGLING =
  /[ ,;|(]*\b(?:phone|ph|tel|mob(?:ile)?|e-?mail|call|contact|fax)?\b[^\p{L}\p{N}]*$/iu;
const LABEL =
  /^.*?\b(?:address|ship(?:ping)? to|deliver(?:y|ed|ing)? (?:to|at|address)|venue|location|pick ?up|drop(?: ?off)?|visit us(?: at)?)\b *[:-] */i;
const NOT_ADDRESS =
  /[\uFFFC?!=@{}]|\b(?:total|order|amount|paid|payment|delivered|item|qty|otp|call|phone|mobile)\b/i;
const MAX_LINES_ABOVE = 4;

interface Line {
  start: number;
  text: string;
}

function toLines(text: string): Line[] {
  let start = 0;
  return text.split('\n').map((line) => {
    const result = { start, text: line };
    start += line.length + 1;
    return result;
  });
}

const looksLikePart = (line: string) =>
  line.length <= 90 &&
  !NOT_ADDRESS.test(line) &&
  (STREET.test(line) || /,/.test(line) || /^\W*\d{1,4}[A-Z]?\b.*[a-z]/i.test(line));

/** The name of an area between the street and the city: "Malleshwaram". */
const AREA = /^\p{Lu}[\p{L} .'-]{2,40}$/u;

const isPostal = (line: string) => POSTAL.some((pattern) => pattern.test(line));

/** Heuristic: groups the lines above a postal code, and accepts single "12 Some Street" lines. */
export function findAddresses(text: string): Found[] {
  const lines = toLines(text);
  const found: Found[] = [];
  let free = 0;
  lines.forEach((full, index) => {
    const gap = full.text.indexOf('\uFFFC');
    const line = gap < 0 ? full : { ...full, text: full.text.slice(0, gap).replace(DANGLING, '') };
    if (SECRET.test(line.text)) return;
    const isLoose = LOOSE_PIN.test(line.text);
    if (!isPostal(line.text) && !isLoose) return;
    let first = index;
    let labelled = LABEL.test(line.text);
    while (!labelled && first > free && index - first < MAX_LINES_ABOVE) {
      const above = lines[first - 1]?.text ?? '';
      labelled = LABEL.test(above);
      const higher = lines[first - 2]?.text ?? '';
      const isArea =
        AREA.test(above) && first - 2 >= free && looksLikePart(higher) && STREET.test(higher);
      if (!labelled && !isArea && !looksLikePart(above)) {
        labelled = /\b(?:address|ship to|deliver(?:y|ing)? to|venue|location)\b[ :]*$/i.test(above);
        break;
      }
      first -= 1;
    }
    const parts = [...lines.slice(first, index), line].map((part) => part.text.replace(LABEL, ''));
    const whole = parts
      .map((part) => collapse(part).replace(/,$/, ''))
      .filter(Boolean)
      .join(', ');
    // A city with a postal code alone also appears in tables and lists.
    if (!STREET.test(whole) && !(labelled && whole.includes(','))) return;
    if (isLoose && !isPostal(line.text) && !labelled && first === index) return;
    if (whole.length < 12 || whole.length > 250) return;
    free = index + 1;
    found.push({
      start: lines[first]?.start ?? line.start,
      end: line.start + line.text.length,
      value: whole,
    });
  });
  for (const line of lines) {
    const end = line.start + line.text.length;
    if (NOT_ADDRESS.test(line.text) || line.text.length > 160) continue;
    if (found.some((other) => line.start < other.end && other.start < end)) continue;
    const match = HOUSE_AND_STREET.exec(line.text.replace(/\t/g, ' '));
    if (match?.[1] && !AMOUNT_OR_DRIVE.test(match[1]))
      found.push({ start: line.start, end, value: collapse(match[1]) });
  }
  return found.sort((a, b) => a.start - b.start);
}
