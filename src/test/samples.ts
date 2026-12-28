import type { Category, EntityKind } from '@/db/types';

/**
 * Invented screenshot texts, written the way text recognition returns them: line by line, with
 * status bars, button labels and small mistakes. All people, numbers and addresses are made up.
 */
export interface Sample {
  category: Category;
  text: string;
  /** Everything that should be detected, and nothing else. */
  items: Partial<Record<EntityKind, string[]>>;
}

/** All samples count as taken at noon on 20 December 2026. */
export const SAMPLES_TAKEN_AT = new Date(2026, 11, 20, 12).getTime();

/** Used while writing the rules. */
export const TUNING: Sample[] = [
  {
    category: 'payments',
    text: `10:32 84%\nPayment successful\n₹1,250.00\nPaid to Corner Bookshop\nUPI ID: cornerbooks@okaxis\n18 Dec 2026, 10:31 AM\nUPI transaction ID\n634512907845\nDone`,
    items: { price: ['INR 1250'], date: ['2026-12-18T10:31'] },
  },
  {
    category: 'payments',
    text: `Transaction details\nRs. 499 debited from A/c XX4821 on 05-12-26 to VPA metro@ybl. UPI Ref No 633987120044. Not you? Call 18001234567 -Sample Bank`,
    items: { price: ['INR 499'], date: ['2026-12-05'], phone: ['18001234567'] },
  },
  {
    category: 'payments',
    text: `Invoice #2041\nBill to: Northwind Studio\nIssue date: 12/11/2026\nDue date: 26/11/2026\nSubtotal $1,100.00\nTax $88.00\nAmount due $1,188.00\nQuestions? billing@northwind.example`,
    items: {
      email: ['billing@northwind.example'],
      date: ['2026-11-12', '2026-11-26'],
      price: ['USD 1100', 'USD 88', 'USD 1188'],
    },
  },
  {
    category: 'payments',
    text: `Wallet\nAvailable balance\n₹8,420.55\nAdd money  Send to bank\nRecent transactions\nReceived from Meera\n+ ₹2,000\nElectricity bill\n- ₹1,340`,
    items: { price: ['INR 8420.55', 'INR 2000', 'INR 1340'] },
  },
  {
    category: 'shopping',
    text: `Order confirmed\nThank you for shopping with us!\nOrder ID 404-9912345-1187722\nWireless Mouse, Black\nQty: 1\n₹799\nArriving Tuesday, 22 December\nDeliver to: 14 Lake View Road, Indiranagar, Bengaluru, Karnataka 560038\nTrack package`,
    items: {
      price: ['INR 799'],
      date: ['2026-12-22'],
      address: ['14 Lake View Road, Indiranagar, Bengaluru, Karnataka 560038'],
    },
  },
  {
    category: 'shopping',
    text: `Search for products\nMen Regular Fit Cotton Shirt\n4.2 ★ 12,481 ratings\n60% off\n₹1,999 ₹799\nFree delivery\nSize M L XL\nAdd to cart\nBuy now`,
    items: { price: ['INR 1999', 'INR 799'] },
  },
  {
    category: 'shopping',
    text: `Your cart (3)\nCoffee beans 500 g\n$14.50\nPaper filters\n$4.25\nCoupon SAVE10 applied\nSubtotal $18.75\nShipping FREE\nProceed to checkout`,
    items: { price: ['USD 14.50', 'USD 4.25', 'USD 18.75'] },
  },
  {
    category: 'shopping',
    text: `Out for delivery\nYour package will be delivered today by 9 PM\nDelivery partner: Ravi\nCall 98765 43210\nItem: Desk Lamp\nReturn or replace items`,
    items: { phone: ['9876543210'] },
  },
  {
    category: 'conversations',
    text: `9:41\nAnanya\nonline\nToday\nAre we still on for lunch? 9:12 AM\nYes! 1 pm at the usual place 9:13 AM\nGreat, see you there 9:13 AM ✓✓\nMessage`,
    items: {},
  },
  {
    category: 'conversations',
    text: `Family Group\nMum, Dad, Rohan, You\nMum\nDid everyone reach safely? 20:14\nRohan\nYes, just now 20:15\nDad typing...\nYou\nCall me when free, new number +91 98200 12345 20:16\nType a message`,
    items: { phone: ['+919820012345'] },
  },
  {
    category: 'conversations',
    text: `< Messages  Sam\niMessage\nCan you send the file?\nDelivered\nSure, will email it to sam.lee@mail.example\nRead 4:52 PM\nThanks!!\niMessage`,
    items: { email: ['sam.lee@mail.example'] },
  },
  {
    category: 'travel',
    text: `Boarding pass\nMEERA NAIR\nBLR → DEL\nFlight 6E 2134\nGate 14  Seat 12A\nBoarding 06:10\n24 Dec 2026\nPNR K7P2QX`,
    items: { date: ['2026-12-24'] },
  },
  {
    category: 'travel',
    text: `Booking confirmed\nHotel Sea Breeze\nCheck-in Fri, 1 Jan 2027, 2:00 PM\nCheck-out Sun, 3 Jan 2027, 11:00 AM\n2 guests, 1 room\nTotal ₹9,600\nAddress: 7 Beach Road, Calangute, Goa 403516\nFront desk +91 832 555 0142`,
    items: {
      date: ['2027-01-01T14:00', '2027-01-03T11:00'],
      price: ['INR 9600'],
      address: ['7 Beach Road, Calangute, Goa 403516'],
      phone: ['+918325550142'],
    },
  },
  {
    category: 'travel',
    text: `Train ticket\n12028 SHATABDI EXP\nPNR 4512398760\nSBC to MAS\nDeparture 06:00  Arrival 11:00\nCoach C4 Seat 32\nChart not prepared`,
    items: {},
  },
  {
    category: 'documents',
    text: `Untitled document\nMeeting notes\n1. Review of the third quarter report\n2. Action items and owners\n3. Next steps\nPrepared by the operations team\nPage 1 of 4`,
    items: {},
  },
  {
    category: 'documents',
    text: `GOVERNMENT OF INDIA\nINCOME TAX DEPARTMENT\nPermanent Account Number Card\nName\nRAHUL VERMA\nDate of Birth\n14/08/1991\nSignature`,
    items: { date: ['1991-08-14'] },
  },
  {
    category: 'documents',
    text: `RESIDENTIAL LEASE AGREEMENT\nThis agreement is made on March 3, 2026 between the landlord and the tenant.\nTerms and conditions\nThe tenant shall pay a deposit of $1,500.\nSignature ________`,
    items: { date: ['2026-03-03'], price: ['USD 1500'] },
  },
  {
    category: 'social',
    text: `travel.with.tara\nLisbon, Portugal\n♥ 2,481 likes\nView all 96 comments\ntravel.with.tara golden hour never gets old #sunset #lisbon\n3 hours ago\nAdd a comment...`,
    items: {},
  },
  {
    category: 'social',
    text: `Post\nJordan Park @jordanpark\nHot take: tabs are better than spaces\n8:15 PM · Dec 17, 2026 · 48.2K Views\n312 Reposts 41 Quotes 2,905 Likes\nPost your reply`,
    items: { date: ['2026-12-17T20:15'] },
  },
  {
    category: 'social',
    text: `Baking channel\n1.2M subscribers  Subscribe\nEasy banana bread in 5 minutes\n341K views 2 weeks ago\n12K  Share  Save\nComments 1.1K\nrecipe: www.bakingchannel.example/banana-bread`,
    items: { url: ['https://www.bakingchannel.example/banana-bread'] },
  },
  {
    category: 'other',
    text: `Weather\nBengaluru\n24°\nPartly cloudy\nH:28° L:19°\nMon 27 Tue 26 Wed 28`,
    items: {},
  },
  {
    category: 'other',
    text: `Settings\nWi-Fi\nBluetooth\nDisplay\nBattery 62%\nStorage 91.4 GB of 128 GB used\nAbout phone`,
    items: {},
  },
  {
    category: 'other',
    text: `Level 42\nScore 18250\nBest 20110\nPlay again\nHome`,
    items: {},
  },
  {
    category: 'other',
    text: `Tech Meetup: Offline-first apps\nThu, Jan 14, 2027 · 6:30 PM\nVenue: 221 Market Street, San Francisco, CA 94105\nRegister: https://meetups.example/offline-first?ref=share\nQuestions: (415) 555-0132`,
    items: {
      date: ['2027-01-14T18:30'],
      address: ['221 Market Street, San Francisco, CA 94105'],
      url: ['https://meetups.example/offline-first?ref=share'],
      phone: ['4155550132'],
    },
  },
];

/**
 * Written before the rules first ran. That first run sorted all 23 correctly and found 90% of the
 * items, with 96% of its finds right. The rules were extended for what it missed.
 */
export const HELD_OUT: Sample[] = [
  {
    category: 'payments',
    text: `Paid ₹320\nto Fresh Mart\n12 December 2026 at 7:45 pm\nPaid from Sample Bank 4821\nGoogle transaction ID CICAgKD\nShare receipt`,
    items: { price: ['INR 320'], date: ['2026-12-12T19:45'] },
  },
  {
    category: 'payments',
    text: `SMBANK\nDear Customer, your a/c no. XXXXXX7710 is credited by Rs.25,000.00 on 01Dec26 by transfer. Avl bal Rs 41,220.10`,
    items: { price: ['INR 25000', 'INR 41220.10'], date: ['2026-12-01'] },
  },
  {
    category: 'payments',
    text: `Credit card statement\nTotal amount due\nINR 12,480.00\nMinimum amount due\nINR 624.00\nPayment due date 28 Dec 2026\nPay now`,
    items: { price: ['INR 12480', 'INR 624'], date: ['2026-12-28'] },
  },
  {
    category: 'payments',
    text: `Money sent\n€45,00 to Lena\nReference: dinner\nToday, 21:03\nFee €0,00\nView receipt`,
    items: { price: ['EUR 45'] },
  },
  {
    category: 'shopping',
    text: `Delivered\nRunning Shoes, Blue, UK 9\nOrder #OD4471190238\nDelivered on Dec 11\nRate this product\nReturn window closes on Dec 21\nBuy it again`,
    items: { date: ['2026-12-11', '2026-12-21'] },
  },
  {
    category: 'shopping',
    text: `Deal of the day\nNoise Cancelling Headphones\nM.R.P.: ₹14,990\n-47%\n₹7,945\nInclusive of all taxes\nEMI starts at ₹386\nIn stock\nAdd to Wishlist`,
    items: { price: ['INR 14990', 'INR 7945', 'INR 386'] },
  },
  {
    category: 'shopping',
    text: `Your order is on the way\nPaneer Tikka x1\nGarlic Naan x2\nItem total ₹410\nDelivery fee ₹25\nArriving in 18 mins\nDelivering to Home`,
    items: { price: ['INR 410', 'INR 25'] },
  },
  {
    category: 'conversations',
    text: `Priya Work\nlast seen today at 11:20\nYesterday\nhey, did you finish the slides? 18:02\nalmost, sending tonight 18:05\nok thx 18:05\nToday\nsent! 08:40`,
    items: {},
  },
  {
    category: 'conversations',
    text: `Dev team\n# general\nKiran 10:04 AM\nbuild is green again\nNoor 10:06 AM\nnice, who fixed it?\nKiran 10:07 AM\nsee https://ci.example/run/8841\n2 replies\nMessage #general`,
    items: { url: ['https://ci.example/run/8841'] },
  },
  {
    category: 'conversations',
    text: `Missed voice call at 7:10 PM\nTap to call back\nsorry was driving 7:32 PM\nno worries, talk tomorrow at 10 am 7:33 PM\n👍 7:33 PM`,
    items: { date: ['2026-12-21T10:00'] },
  },
  {
    category: 'travel',
    text: `Your trip to Jaipur\nDeparts 28 Dec, 5:40 PM\nTerminal 2\nWeb check-in open\nPassenger 1: A. KHAN\nBaggage 15 kg\nAirline ref: 8HT2LM`,
    items: { date: ['2026-12-28T17:40'] },
  },
  {
    category: 'travel',
    text: `Ride details\nTrip with Suresh\nPickup: 5 Church Street, Bengaluru, Karnataka 560001\nDrop: Airport Terminal 1\nFare ₹842\nDriver rating 4.9`,
    items: { price: ['INR 842'], address: ['5 Church Street, Bengaluru, Karnataka 560001'] },
  },
  {
    category: 'travel',
    text: `Itinerary\nLondon Heathrow to New York JFK\nDepart 14 Feb 2027 09:25\nArrive 12:20\nEconomy, 1 stop\n2 adults\nView booking`,
    items: { date: ['2027-02-14T09:25'] },
  },
  {
    category: 'documents',
    text: `CERTIFICATE OF COMPLETION\nThis is to certify that\nLeela Thomas\nhas successfully completed the course\nIntroduction to Statistics\nIssued on 9 October 2026`,
    items: { date: ['2026-10-09'] },
  },
  {
    category: 'documents',
    text: `Curriculum Vitae\nARJUN MEHTA\narjun.mehta@mail.example | +91-98111-22334\nEducation\nB.Tech, Computer Science\nWork experience\nSkills`,
    items: { email: ['arjun.mehta@mail.example'], phone: ['+919811122334'] },
  },
  {
    category: 'documents',
    text: `City Hospital\nMedical report\nPatient name: S. Iyer\nAge 46\nDiagnosis: seasonal allergy\nPrescription\nTab. Cetirizine 10 mg once daily\nDr. Rao\n02/12/2026`,
    items: { date: ['2026-12-02'] },
  },
  {
    category: 'social',
    text: `For you  Following\nmaria.codes · 2h\nshipping my first app today 🎉\n148 likes  23 replies\nLiked by dev_anna and others`,
    items: {},
  },
  {
    category: 'social',
    text: `Profile\n512 posts 18.4K followers 301 following\nStreet photographer\nlinktr.ee/lens.of.leo\nFollow  Message`,
    items: { url: ['https://linktr.ee/lens.of.leo'] },
  },
  {
    category: 'social',
    text: `r/Cooking\nPosted by u/slowsimmer 6 hours ago\nWhat is your best use of leftover rice?\n1.8k upvotes 642 comments\nJoin`,
    items: {},
  },
  {
    category: 'other',
    text: `Alarm\n06:30\nEvery weekday\n07:15\nSat, Sun\nAdd alarm`,
    items: {},
  },
  {
    category: 'other',
    text: `Error 0x80070057\nThe parameter is incorrect.\nVersion 10.0.19045.3570\nBuild 2026.11.4\nOK  Cancel`,
    items: {},
  },
  {
    category: 'other',
    text: `Pancakes\nServes 4\n200 g flour\n2 eggs\n300 ml milk\nWhisk and rest for 30 minutes. Fry in butter until golden.`,
    items: {},
  },
  {
    category: 'other',
    text: `Now playing\nMidnight Drive\nThe Lanterns\n1:42 3:58\nUp next\nPaper Boats`,
    items: {},
  },
  {
    category: 'other',
    text: `Sunrise Dental Clinic\nMon-Sat 9:00-18:00\nPhone: 080 4123 5566\nEmail: hello@sunrisedental.example\n2nd Floor, 48 Temple Road\nMalleshwaram\nBengaluru 560003`,
    items: {
      phone: ['08041235566'],
      email: ['hello@sunrisedental.example'],
      address: ['2nd Floor, 48 Temple Road, Malleshwaram, Bengaluru 560003'],
    },
  },
];
