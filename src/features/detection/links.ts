import type { Span } from './text';

export interface Found extends Span {
  value: string;
}

const EMAIL = /[a-z0-9][a-z0-9._%+-]{0,63}@(?:[a-z0-9-]{1,63}\.){1,4}[a-z]{2,24}(?![a-z0-9@-])/gi;

export function findEmails(text: string): Found[] {
  return Array.from(text.matchAll(EMAIL), (match) => ({
    start: match.index,
    end: match.index + match[0].length,
    value: match[0].toLowerCase(),
  }));
}

/** Endings accepted without "https://" or "www.", so that "report.pdf" or "end.The" is no link. */
const ENDINGS =
  'com|org|net|edu|gov|int|info|biz|in|io|co|ai|app|dev|me|tv|gg|ly|be|to|gl|ee|uk|us|eu|ca|au|de|fr|sg|ae|nz|shop|store|online|site|xyz|tech|blog|news|link|page|club|live|cloud|design|studio|travel|health|bank|money|pay';
const HOST = '(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)';
const REST = '(?::\\d{2,5})?(?:[/?#][^\\s\\uFFFC<>"|]{0,500})?';
const LINK = new RegExp(
  `(?<![\\w@.-])(?:(https?://)(?:${HOST}{1,5}[a-z]{2,24})|www\\.${HOST}{1,4}[a-z]{2,24}|${HOST}{1,4}(?:${ENDINGS}))(?![\\w@-])${REST}`,
  'gi',
);

const count = (text: string, character: string) => text.split(character).length - 1;

/** Removes what belongs to the sentence around a link: ".", "," or a bracket that was not opened. */
function trimEnd(link: string): string {
  let result = link;
  for (;;) {
    const last = result.at(-1) ?? '';
    const unopened = last === ')' && count(result, ')') > count(result, '(');
    if (!unopened && !/[.,;:!?'"\]}*\u2019\u201d]/.test(last)) return result;
    result = result.slice(0, -1);
  }
}

/**
 * Emails are read between the two kinds: a link may contain an email address, and the end of an
 * email address looks like a bare link.
 */
export function findLinks(text: string, kind: 'explicit' | 'bare'): Found[] {
  const found: Found[] = [];
  for (const match of text.matchAll(LINK)) {
    const isBare = !match[1] && !/^www\./i.test(match[0]);
    if (isBare !== (kind === 'bare')) continue;
    const host = /^(?:https?:\/\/)?[^/?#:]+/i.exec(match[0])?.[0] ?? '';
    // Sentences that lost the space after the full stop, and degrees: "Thanks.In", "B.COM".
    if (isBare && /\.[a-z]*[A-Z][a-zA-Z]*$/.test(host)) continue;
    const following = text.slice(match.index + match[0].length, match.index + match[0].length + 3);
    // Screens shorten long links. Half a link leads nowhere, so only the site is kept.
    const shortened = /(?:\u2026|\.\.\.?)$/.test(match[0]) || /^(?:\u2026|\.\.)/.test(following);
    const shown = shortened ? host : trimEnd(match[0]);
    const address = host.replace(/^https?:\/\//i, '').toLowerCase();
    found.push({
      start: match.index,
      end: match.index + match[0].length,
      value: `${match[1]?.toLowerCase() ?? 'https://'}${address}${shown.slice(host.length)}`,
    });
  }
  return found;
}
