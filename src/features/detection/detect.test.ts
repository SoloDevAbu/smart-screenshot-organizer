/** @jest-environment node */
import type { EntityKind } from '@/db/types';

import { detectItems } from './detect';

const NOW = new Date(2026, 11, 20, 12).getTime();
const values = (kind: EntityKind, text: string, dayFirst = true) =>
  detectItems(text, NOW, dayFirst)
    .filter((item) => item.kind === kind)
    .map((item) => item.value);

describe('links and emails', () => {
  it.each([
    ['See (https://Example.com/A_(b)).', ['https://example.com/A_(b)']],
    ['open example.co.in/offers, now', ['https://example.co.in/offers']],
    ['http://example.org:8080/a?b=c#d', ['http://example.org:8080/a?b=c#d']],
    // Half a link would open the wrong page.
    ['https://example.com/very/long…', ['https://example.com']],
    ['example.com/very/lo...', ['https://example.com']],
    [
      'https://shop.example.com/leave?email=me@mail.com&t=1',
      ['https://shop.example.com/leave?email=me@mail.com&t=1'],
    ],
    // Not links.
    ['Thanks.In the end.To be sure', []],
    ['B.COM (HONS), B.TECH, THANKS.IN CASE', []],
    ['report.pdf v1.2.3 photo.jpg e.g. this', []],
    ['name@okaxis user@example.com', []],
    ['javascript:alert(1) file:///etc/hosts', []],
  ])('%s', (text, expected) => expect(values('url', text)).toEqual(expected));

  it('reads emails in lower case and leaves payment ids alone', () => {
    expect(values('email', 'Mail: Jo.Do+x@Example.CO.UK. or jo@okaxis')).toEqual([
      'jo.do+x@example.co.uk',
    ]);
  });
});

describe('phone numbers', () => {
  it.each([
    ['+44 20 7946 0958', ['+442079460958']],
    ['+1 (415) 555-0132', ['+14155550132']],
    ['98765 43210 / 91234-56780', ['9876543210', '9123456780']],
    ['Tel: 022 2345 6789', ['02223456789']],
    ['Call 98200 12345 20:16', ['9820012345']],
    ['+91 98200 12345 3 missed calls', ['+919820012345']],
    ['+1 415 555 0132 2 new messages', ['+14155550132']],
    ['98765 43210 2 days ago', ['9876543210']],
    ['98765 43210 91234 56780', ['9876543210', '9123456780']],
    ['tel +44 (0)20 7946 0958', ['+442079460958']],
    ['Order 4049, call 98765 43210', ['9876543210']],
    ['Customer care: 1860 500 1234', ['18605001234']],
    // Long numbers that are something else.
    ['Order no. 9876543210', []],
    ['UPI transaction ID\n9876543210', []],
    ['A/c 9876543210987', []],
    ['Customer support ticket 48213377', []],
    ['Contact us. Order 40499123', []],
    ['Phone order no. 40499123', []],
    ['4111 1111 1111 1111', []],
    ['1234567890123456789', []],
    ['192.168.100.200', []],
    ['Score 18250 20110', []],
  ])('%s', (text, expected) => expect(values('phone', text)).toEqual(expected));
});

describe('dates', () => {
  it.each([
    ['2026-12-28T15:30', ['2026-12-28T15:30']],
    ['28/12/2026, 3:30 pm', ['2026-12-28T15:30']],
    ['12:05 AM on 1st March 2027', ['2027-03-01T00:05']],
    ['28-Dec-26 and 3.2.2027', ['2026-12-28', '2027-02-03']],
    ["Feb 29, 2028 | 29 Feb '27", ['2028-02-29']],
    // Without a year, the closest one counts.
    ['5 Jan', ['2027-01-05']],
    ['30 Nov at 9am', ['2026-11-30T09:00']],
    ['Dec 28 10:30', ['2026-12-28T10:30']],
    ['15 Aug 2019,10:31 AM', ['2019-08-15T10:31']],
    ['28/12/2026,10:31', ['2026-12-28T10:31']],
    ['meet tomorrow at 5 pm', ['2026-12-21T17:00']],
    // Not dates.
    ['31/02/2026 45/13/2026', []],
    ['you may 2 times, 24/7, 1/2 cup', []],
    ['ok see you tomorrow 18:05', []],
    ['see you tomorrow\n7:33 PM', []],
    ['tomorrow is fine', []],
    ['Version 10.0.19045 Build 2026.11.4', []],
  ])('%s', (text, expected) => expect(values('date', text)).toEqual(expected));

  it('reads 3/4 the way the phone writes dates', () => {
    expect(values('date', '3/4/2026')).toEqual(['2026-04-03']);
    expect(values('date', '3/4/2026', false)).toEqual(['2026-03-04']);
    expect(values('date', '28/12/2026', false)).toEqual(['2026-12-28']);
  });
});

describe('prices', () => {
  it.each([
    ['₹1,23,456.78', ['INR 123456.78']],
    ['Rs.500 Rs 20/- INR 7', ['INR 500', 'INR 20', 'INR 7']],
    ['1.234,56 €', ['EUR 1234.56']],
    ['£9.50 US$5 A$ 3', ['GBP 9.50', 'USD 5', 'AUD 3']],
    ['₹1.5 lakh, ₹2 Cr, $3.2M', ['INR 150000', 'INR 20000000', 'USD 3200000']],
    ['₹799 M L XL, $25 M, Rs 45 L', ['INR 799', 'USD 25', 'INR 45']],
    ['HK$50 CA$51 R$ 52 NZ$20 MX$9', ['HKD 50', 'CAD 51', 'BRL 52', 'NZD 20', 'MXN 9']],
    ['₹0.00 and 50% off', []],
    ['cars 500, 4 usdc, 12 inrush', []],
  ])('%s', (text, expected) => expect(values('price', text)).toEqual(expected));
});

describe('addresses', () => {
  it.each([
    ['Ship to:\n221B Baker Street\nLondon NW1 6XE', ['221B Baker Street, London NW1 6XE']],
    [
      'Flat 4, Rose Apartments\nMG Road\nPune, Maharashtra - 411001\nPhone 98765 43210',
      ['Flat 4, Rose Apartments, MG Road, Pune, Maharashtra - 411001'],
    ],
    ['We moved to 48 Temple Road', []],
    ['Address: 48 Temple Road', ['48 Temple Road']],
    [
      'MG Road, Bengaluru, Karnataka 560038 Phone 98765 43210',
      ['MG Road, Bengaluru, Karnataka 560038'],
    ],
    ['Block card OTP - 482913', []],
    ['Pay near you\nOTP - 482913', []],
    ['15 min drive\nAirport, 20 min drive\n10 minutes from the main road', []],
    ['15 GB Google Drive\n64 GB USB Drive', []],
    ['Order total 560001', []],
    ['5 St Louis fans', []],
  ])('%s', (text, expected) => expect(values('address', text)).toEqual(expected));
});

it('keeps each value once, with the text that was on the screen', () => {
  expect(detectItems('Pay Rs. 500\nTotal ₹500', NOW, true)).toEqual([
    { kind: 'price', value: 'INR 500', label: 'Rs. 500' },
  ]);
});

it('stays fast on long and hostile text', () => {
  const texts = [
    '1 '.repeat(20_000),
    'a.'.repeat(20_000),
    '12 Aa '.repeat(9_000),
    ',1'.repeat(20_000),
    '\n1 A'.repeat(9_000),
    '-'.repeat(40_000),
  ];
  const start = performance.now();
  for (const text of texts) detectItems(text, NOW, true);
  expect(performance.now() - start).toBeLessThan(2_000);
});
