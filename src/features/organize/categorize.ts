import type { DetectedItem } from '@/features/detection/detect';
import type { Category } from '@/db/types';

export interface Categorized {
  category: Category;
  /** The words that decided it, to show to the user. Null for "other". */
  reason: string | null;
}

type Rules = readonly (readonly [points: number, words: string])[];

/**
 * Words and phrases that point to a category. 3 points decide on their own, 2 need one more hint,
 * 1 is only a hint. Phrases are regular expressions, matched as whole words in any case.
 */
const RULES: Record<Exclude<Category, 'other'>, Rules> = {
  payments: [
    [
      3,
      'payment (?:successful|completed?|received|failed)|money (?:sent|received)|paid to|paid from|upi (?:id|ref(?:erence)?|transaction)(?: (?:id|no))?|transaction (?:id|successful|details)|credit card statement|(?:total|minimum|amount) (?:amount )?due|bank statement|google pay|gpay|phonepe|paytm|bhim|paypal|venmo|(?:debited|credited) (?:from|to|by|with|for|in)|account balance|available balance|av(?:ai)?l\\.? bal(?:ance)?',
    ],
    [
      2,
      'invoice|debited|credited|receipt|wallet|sent to|received from|utr|neft|imps|rtgs|vpa|iban|due date|cashback|refund(?:ed)?|bill to|recharge|send money|add money|net banking|loan|a/c',
    ],
    [1, 'transactions?|paid|payment|bank|balance|bill|upi|tax|fee|amount|total'],
  ],
  shopping: [
    [
      3,
      'add to (?:cart|bag|basket|wishlist)|buy (?:now|it again)|proceed to (?:checkout|buy|pay)|order (?:confirmed|placed|summary|details|#|id|number|no)|your (?:cart|order|bag|basket)|out for delivery|track (?:package|order|shipment|your order)|deal of the day|shopping (?:cart|bag)|amazon|flipkart|myntra|meesho|ajio|nykaa|ebay|etsy|walmart|aliexpress|swiggy|zomato|blinkit|zepto|bigbasket|doordash|uber eats',
    ],
    [
      2,
      'free (?:delivery|shipping)|checkout|in stock|out of stock|m\\.?r\\.?p|coupon|wishlist|shipped|return (?:window|policy|or replace)|rate this product|inclusive of all taxes|delivery (?:fee|partner|by)|item total|\\d{1,2}% off|sold by|cash on delivery|seller',
    ],
    [
      1,
      'delivered|delivery|qty|quantity|size|ratings?|reviews|offers?|discount|arriving|subtotal|items?|emi|sale|price|order',
    ],
  ],
  travel: [
    [
      3,
      'boarding(?: pass)?|itinerary|e-?ticket|train ticket|bus ticket|your trip|trip (?:with|details|to)|web check-?in|ride details|pnr|check-?in[^\\n]*\\n(?:[^\\n]*\\n)?[^\\n]*check-?out|irctc|makemytrip|goibibo|airbnb|booking\\.com|expedia|cleartrip|redbus|booking confirmed',
    ],
    [
      2,
      'flight|airlines?|airport|terminal|depart(?:s|ure)?|passengers?|baggage|hotel|check-?in|check-?out|layover|gate \\w{1,3}|seat \\w{1,4}|fare|uber|ola|lyft|platform \\d+|coach|guests',
    ],
    [
      1,
      'arrival|arrives?|train|bus|cab|ride|driver|pickup|drop|trip|ticket|economy|booking|rooms?|nights?|adults?',
    ],
  ],
  conversations: [
    [
      3,
      'type a message|last seen|imessage|whatsapp|end-to-end encrypted|typing(?:\\.\\.\\.|\\u2026)|missed (?:voice|video) call|message #\\w+|text message|reply to \\w+|new messages?|write a message',
    ],
    [
      2,
      'online|unread|voice message|this message was deleted|forwarded|delivered\\n|read \\d{1,2}:\\d{2}|group',
    ],
    [1, 'today|yesterday|message|messages|hey|hi|hello|ok|okay|thanks|thx|lol|haha|sorry|see you'],
  ],
  social: [
    [
      3,
      '[\\d.,]+[km]? (?:likes|followers|reposts|retweets|upvotes|subscribers)|add a comment|view all \\d+ comments|liked by|post your reply|posted by|for you\\s+following|instagram|facebook|twitter|linkedin|reddit|tiktok|youtube|snapchat|threads|pinterest|r/\\w+|what.s on your mind|suggested for you',
    ],
    [
      2,
      '[\\d.,]+[km]? (?:views|posts|comments|replies)|subscribe|followers|following|retweet|repost|reels?|hashtag|(?:#[a-z]\\w+\\s*){2,}',
    ],
    [1, 'likes?|comments?|share|follow|story|stories|post|profile|(?:hours?|days?|weeks?) ago'],
  ],
  documents: [
    [
      3,
      'permanent account number|aadhaar|passport|driving licen[cs]e|date of birth|certificate|agreement|curriculum vitae|resume|medical report|prescription|page \\d+ of \\d+|untitled document|terms and conditions|government of|income tax|affidavit|to whom(?:soever)? it may concern|this is to certify|mark ?sheet|report card|insurance policy|offer letter|google docs|abstract',
    ],
    [
      2,
      'signature|patient(?: name)?|diagnosis|meeting notes|minutes of|work experience|education|hereby|tenant|landlord|section \\d+|chapter \\d+|table of contents|syllabus|question paper|\\.pdf|\\.docx?|identity card|id card',
    ],
    [
      1,
      'report|notes|name|issued|page|document|department|university|skills|course|clause|dear|sincerely|regards',
    ],
  ],
};

/** Earlier ones win a tie. */
const ORDER = ['travel', 'payments', 'shopping', 'conversations', 'social', 'documents'] as const;
const ENOUGH = 3;
const MAX_TEXT = 8_000;

const COMPILED = ORDER.map((category) => ({
  category,
  rules: RULES[category].map(([points, words]) => ({
    points,
    pattern: new RegExp(`(?<![a-z0-9])(?:${words})(?![a-z0-9])`, 'gi'),
  })),
}));

/** Hints that are not words: amounts belong to buying and paying, many clock times to a chat. */
function shapePoints(category: Category, text: string, items: readonly DetectedItem[]): number {
  if (category === 'payments' || category === 'shopping') {
    return items.some((item) => item.kind === 'price') ? 1 : 0;
  }
  if (category === 'conversations') {
    const times = text.match(/\b\d{1,2}:\d{2}(?: ?[ap]m)?\b\W{0,4}$/gim)?.length ?? 0;
    // Never enough alone: alarms and timetables look the same.
    return times >= 3 ? 2 : times === 2 ? 1 : 0;
  }
  return 0;
}

/** Decides the category from words alone, on the phone, and says which words decided it. */
export function categorize(input: string, items: readonly DetectedItem[]): Categorized {
  const text = input.slice(0, MAX_TEXT);
  let best: Categorized = { category: 'other', reason: null };
  let bestScore = ENOUGH - 1;
  for (const { category, rules } of COMPILED) {
    let score = shapePoints(category, text, items);
    const shown: string[] = [];
    if (score === 2) shown.push('several message times');
    const seen = new Set<string>();
    for (const { points, pattern } of rules) {
      for (const [match] of text.matchAll(pattern)) {
        const word = match.replace(/\s+/g, ' ').trim().toLowerCase();
        if (seen.has(word)) continue;
        seen.add(word);
        score += points;
        const isNew = !shown.some((other) => other.includes(word));
        if (isNew && shown.length < 3 && word.length <= 40) shown.push(`"${word}"`);
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = { category, reason: `Found ${shown.join(', ')}` };
    }
  }
  return best;
}
