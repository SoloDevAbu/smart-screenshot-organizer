import type { Found } from './links';
import { before } from './text';

const CANDIDATE =
  /(?<![\w.,/#*\uFFFC-])(?:\+ ?)?\(?\d(?:[ .\u00a0-]?[()]?[ -]?\d){6,14}(?![\w/#*]|[.,:-]\d)/g;

/** Names of long numbers that are not phone numbers. */
const OTHER_NUMBER =
  /\b(?:order|txn|transaction|ref(?:erence)?|utr|rrn|upi|id|a\/?c|acc(?:oun)?t|invoice|bill|receipt|tracking|awb|shipment|pnr|ticket|booking|card|otp|code|pin|aadhaar|passport|policy|imei|serial|consumer|customer(?! care)|member(?:ship)?|roll|isbn|barcode|gstin|amount|total|balance)\b/gi;
const CALL_WORD =
  /\b(?:call|tel|telephone|phone|ph|mob(?:ile)?|cell|contact|whatsapp|helpline|toll[ -]?free|dial|sms|customer care|support|fax)\b/gi;
/** A word such as "call" only makes an unusual number a phone number when it is this close. */
const CALL_WORD_REACH = 28;

const FORMATS = [
  // India: ten digits starting with 6-9, in one piece or in the usual groups.
  /^(?:0|91[ -]?)?[6-9]\d{9}$/,
  /^(?:0|91[ -])?[6-9]\d{4}[ -]\d{5}$/,
  /^(?:0|91[ -])?[6-9]\d{2}[ -]\d{3}[ -]\d{4}$/,
  // Free numbers, such as 1800 123 4567.
  /^1[ -]?8\d{2}[ -]\d{3}[ -]?\d{3,4}$/,
  // North America: (415) 555-0132, 415-555-0132 and 415.555.0132.
  /^(?:1[ .-]?)?\([2-9]\d{2}\) ?\d{3}[ .-]?\d{4}$/,
  /^(?:1[ .-])?[2-9]\d{2}([.-])\d{3}\1\d{4}$/,
];

/** Digits in a full number, with the country code. Others may have up to 13, which is plenty. */
const LENGTHS: readonly (readonly [prefix: RegExp, digits: number])[] = [
  [/^[17]/, 11],
  [/^(?:33|34|61|94)/, 11],
  [/^65/, 10],
  [/^(?:44|91|92|971|39|81)/, 12],
];

/** The position of the last such word, or -1. */
function lastWord(pattern: RegExp, context: string): number {
  return Array.from(context.matchAll(pattern)).at(-1)?.index ?? -1;
}

/** The number itself and shorter versions without the groups at its end: "98200 12345 3". */
function shorterVersions(written: string): string[] {
  const versions = [written];
  for (let end = written.lastIndexOf(' '); end > 0; end = written.lastIndexOf(' ', end - 1)) {
    versions.push(written.slice(0, end));
  }
  return versions;
}

const digitsOf = (written: string) => written.replace(/\D/g, '');

function pickNumber(written: string, context: string): { shown: string; value: string } | null {
  const versions = shorterVersions(written);
  if (written.startsWith('+')) {
    for (const shown of versions) {
      // In "+44 (0)20", the zero is only for calls inside the country.
      const digits = digitsOf(shown.replace(/\(0\)/, ''));
      const most = LENGTHS.find(([prefix]) => prefix.test(digits))?.[1] ?? 13;
      if (digits.length <= most) return digits.length < 8 ? null : { shown, value: `+${digits}` };
    }
    return null;
  }
  const call = lastWord(CALL_WORD, context);
  // The word closest to the number says what it is.
  if (lastWord(OTHER_NUMBER, context) > call) return null;
  const usual = versions.find((version) => FORMATS.some((format) => format.test(version)));
  const isAnnounced = call >= 0 && context.length - call <= CALL_WORD_REACH;
  const shown = usual ?? (isAnnounced ? versions.find((v) => digitsOf(v).length <= 12) : undefined);
  const value = shown && digitsOf(shown);
  return shown && value && value.length >= 7 ? { shown, value } : null;
}

/** Values are the digits to dial, with "+" when the country code was written. */
export function findPhones(text: string): Found[] {
  const found: Found[] = [];
  const candidate = new RegExp(CANDIDATE);
  for (let match = candidate.exec(text); match; match = candidate.exec(text)) {
    const start = match.index;
    const picked = pickNumber(match[0].replace(/\u00a0/g, ' '), before(text, start));
    if (picked) found.push({ start, end: start + picked.shown.length, value: picked.value });
    // What was left out may be the start of the next number.
    const used = picked?.shown ?? /^\D*\d+/.exec(match[0])?.[0] ?? match[0];
    candidate.lastIndex = start + used.length;
  }
  return found;
}
