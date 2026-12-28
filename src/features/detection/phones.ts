import type { Found } from './links';
import { before } from './text';

const CANDIDATE =
  /(?<![\w.,/#*\uFFFC-])(?:\+ ?)?\(?\d(?:[ .\u00a0-]?[()]?[ -]?\d){6,14}(?![\w/#*]|[.,:-]\d)/g;

/** Names of long numbers that are not phone numbers. */
const OTHER_NUMBER =
  /\b(?:order|txn|transaction|ref(?:erence)?|utr|rrn|upi|id|a\/?c|acc(?:oun)?t|invoice|bill|receipt|tracking|awb|shipment|pnr|ticket|booking|card|otp|code|pin|aadhaar|passport|policy|imei|serial|consumer|customer|member(?:ship)?|roll|isbn|barcode|gstin|amount|total|balance)\b[^\n]*(?:\n[^\n]*)?$/i;
const CALL_WORD =
  /\b(?:call|tel|phone|ph|mob(?:ile)?|cell|contact|whatsapp|helpline|toll[ -]?free|dial|sms|customer care|support|fax)\b[^\n]{0,20}\n?[^\n]{0,4}$/i;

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

/** Values are the digits to dial, with "+" when the country code was written. */
export function findPhones(text: string): Found[] {
  const found: Found[] = [];
  for (const match of text.matchAll(CANDIDATE)) {
    const written = match[0].replace(/\u00a0/g, ' ');
    const digits = written.replace(/\D/g, '');
    const international = written.startsWith('+');
    const context = before(text, match.index);
    const announced = CALL_WORD.test(context);
    const isPhone = international
      ? digits.length >= 8
      : announced ||
        (!OTHER_NUMBER.test(context) && FORMATS.some((format) => format.test(written)));
    if (!isPhone || digits.length > 15) continue;
    found.push({
      start: match.index,
      end: match.index + match[0].length,
      value: (international ? '+' : '') + digits,
    });
  }
  return found;
}
