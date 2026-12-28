import type { Found } from './links';

const CODES: Record<string, string> = {
  '\u20b9': 'INR',
  rs: 'INR',
  $: 'USD',
  us$: 'USD',
  '\u20ac': 'EUR',
  '\u00a3': 'GBP',
  '\u00a5': 'JPY',
  a$: 'AUD',
  au$: 'AUD',
  c$: 'CAD',
  ca$: 'CAD',
  hk$: 'HKD',
  mx$: 'MXN',
  nt$: 'TWD',
  nz$: 'NZD',
  r$: 'BRL',
  s$: 'SGD',
};
const SCALES: Record<string, number> = {
  k: 1e3,
  l: 1e5,
  lac: 1e5,
  lakh: 1e5,
  m: 1e6,
  mn: 1e6,
  million: 1e6,
  cr: 1e7,
  crore: 1e7,
  b: 1e9,
  bn: 1e9,
  billion: 1e9,
};

const SIGN = '\\u20b9|(?<![a-z])(?:us|au|ca|hk|mx|nt|nz|[acrs])?\\$|\\u20ac|\\u00a3|\\u00a5';
const WORD = 'inr|usd|eur|gbp|jpy|aed|sgd|aud|cad';
const NUMBER = '(\\d{1,3}(?:[,.]\\d{2,3})+(?:[.,]\\d{1,2})?|\\d{1,12}(?:[.,]\\d{1,2})?)(?![\\d])';
// "₹5L" is five lakh, but in "₹799 M L XL" the letters are sizes.
const SCALE = '(?:([klmb]|cr|mn|bn)\\b| ?(lacs?|lakhs?|mn|million|cr|crores?|bn|billion)\\b)?';
const PRICE = new RegExp(
  `(?:(${SIGN})|(?<![a-z\\d])(rs\\b\\.?|rs\\.?(?=\\d)|${WORD})) ?${NUMBER}${SCALE}` +
    // After the number, "Rs" and codes are common, "$" and the pound sign are not.
    `|(?<![\\w.,/-])${NUMBER} ?(?:(\\u20ac|\\u20b9)|(rs|${WORD})\\b|(/-)(?![\\d]))`,
  'gi',
);

/** Reads 1,23,456.78 and 1.234,56 alike: the last separator is a decimal one if 1-2 digits follow. */
function readNumber(written: string): number {
  const decimals = /[.,](\d{1,2})$/.exec(written);
  const whole = decimals ? written.slice(0, decimals.index) : written;
  return Number(`${whole.replace(/[.,]/g, '')}.${decimals?.[1] ?? '0'}`);
}

/** Values are a currency code and an amount: "INR 1234.50". */
export function findPrices(text: string): Found[] {
  const found: Found[] = [];
  for (const match of text.matchAll(PRICE)) {
    const currency = (match[1] ?? match[2] ?? match[7] ?? match[8] ?? 'rs')
      .toLowerCase()
      .replace('.', '');
    const scale = SCALES[(match[4] ?? match[5] ?? '').toLowerCase().replace(/s$/, '')] ?? 1;
    const amount = readNumber(match[3] ?? match[6] ?? '') * scale;
    if (!(amount > 0)) continue;
    found.push({
      start: match.index,
      end: match.index + match[0].length,
      value: `${CODES[currency] ?? currency.toUpperCase()} ${Number.isInteger(amount) ? amount : amount.toFixed(2)}`,
    });
  }
  return found;
}
