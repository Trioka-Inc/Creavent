import { renderEmail } from './render-email.js';

const base = { name: 'Rhea Montoya', url: 'http://localhost:3000/organizer/events/1/applications', supportEmail: 'support@creavent.example' };

// The Phase 3 emails (spec §8.1): subjects name the shop and event, and the
// body links to the page that needs action.
describe('core loop emails', () => {
  it('tells the organizer about a new application', async () => {
    const email = await renderEmail('application_submitted', { ...base, shopName: "Lola's Ukay", eventName: 'Lanang Holiday Flea' });

    expect(email.subject).toBe("New application: Lola's Ukay for Lanang Holiday Flea");
    expect(email.text).toContain('Hi Rhea,');
    expect(email.text).toContain(base.url);
  });

  it('tells the organizer about a withdrawal', async () => {
    const email = await renderEmail('application_withdrawn', { ...base, shopName: "Lola's Ukay", eventName: 'Lanang Holiday Flea' });

    expect(email.subject).toBe("Lola's Ukay withdrew their application to Lanang Holiday Flea");
  });
});

// Approval is when a vendor can see an event's slot prices (docs/event-shop/02 P1).
describe('the approval email', () => {
  const approved = { ...base, eventName: 'Lanang Holiday Flea', note: null };

  it('says the slot prices can be seen now', async () => {
    const email = await renderEmail('application_approved', { ...approved, slotChoice: false });

    expect(email.text).toContain('You can now see the slot prices on your application page.');
    expect(email.text).toContain('Next, they assign you a slot.');
    expect(email.text).not.toContain('preferred slot');
  });

  it('asks the vendor to pick or check a preferred slot where vendors choose', async () => {
    const email = await renderEmail('application_approved', { ...approved, slotChoice: true });

    expect(email.text).toContain('Pick your preferred slot there, or check the one you picked');
  });
});

// A vendor's slots are named together (decision P6).
describe('emails about several slots', () => {
  const assigned = { ...base, eventName: 'Lanang Holiday Flea', amount: '₱2,300', deadlineAt: '2026-12-01T08:00:00Z', instructions: ['GCash: 0900 000 1093'] };

  it('says "slots" for more than one', async () => {
    const email = await renderEmail('slot_assigned', { ...assigned, slotLabel: 'A-01, B-01' });

    expect(email.subject).toBe('Slots A-01, B-01 at Lanang Holiday Flea: pay to confirm');
    expect(email.text).toContain('assigned you slots A-01, B-01');
  });

  it('keeps "slot" for one', async () => {
    const email = await renderEmail('slot_assigned', { ...assigned, slotLabel: 'A-01' });

    expect(email.subject).toBe('Slot A-01 at Lanang Holiday Flea: pay to confirm');
  });

  it('tells the organizer that every slot opened again', async () => {
    const email = await renderEmail('slot_released', { ...base, shopName: "Lola's Ukay", eventName: 'Lanang Holiday Flea', slotLabel: 'A-01, A-02', newPreference: 'B-01' });

    expect(email.subject).toBe("Lola's Ukay released slots A-01, A-02");
    expect(email.text).toContain('The slots are open again');
    expect(email.text).toContain("They'd like slot B-01 instead.");
  });
});

// The Phase 4 emails to vendors (spec §8.1, decisions Q4, Q8).
describe('event changed and canceled emails', () => {
  it('shows the new and old time, and keeps the slot', async () => {
    const email = await renderEmail('event_changed', {
      ...base,
      eventName: 'Matina Night Flea',
      slotLabel: 'A-03',
      changes: [{ label: 'When', from: 'Sat, Nov 14 · 5 PM to 11 PM', to: 'Sat, Nov 14 · 4 PM to 11 PM' }],
    });

    expect(email.subject).toBe('Matina Night Flea: new date or time');
    expect(email.text).toContain('Your slot A-03 stays the same.');
    expect(email.text).toContain('Now: Sat, Nov 14 · 4 PM to 11 PM');
    expect(email.text).toContain('Was: Sat, Nov 14 · 5 PM to 11 PM');
  });

  it('names both changes in the subject', async () => {
    const email = await renderEmail('event_changed', {
      ...base,
      eventName: 'Matina Night Flea',
      slotLabel: null,
      changes: [
        { label: 'When', from: 'a', to: 'b' },
        { label: 'Where', from: 'c', to: 'd' },
      ],
    });

    expect(email.subject).toBe('Matina Night Flea: new date or time and place');
    expect(email.text).not.toContain('stays the same');
  });

  it('gives the reason and who to contact about a refund', async () => {
    const email = await renderEmail('event_canceled', {
      ...base,
      eventName: 'Pasalubong and Handmade Fair',
      schedule: 'Fri, Nov 20 to Sun, Nov 22 · 9 AM to 5 PM daily',
      place: 'Tagpo Fair Grounds, Davao City',
      slotLabel: 'C-07',
      reason: 'Typhoon signal 2 over Davao.',
      organizerName: 'Habi Events',
      organizerContact: '0900 000 0187',
    });

    expect(email.subject).toBe('Pasalubong and Handmade Fair is canceled');
    expect(email.text).toContain('Typhoon signal 2 over Davao.');
    expect(email.text).toContain('Contact Habi Events: 0900 000 0187.');
    expect(email.text).toContain('Your slot C-07');
  });
  it('tells the organizer why their event is hidden and how to reach support', async () => {
    const email = await renderEmail('event_hidden', {
      ...base,
      eventName: 'Black Friday Mega Ukay',
      reason: 'Your event photos match a different event.',
    });

    expect(email.subject).toBe('We hid Black Friday Mega Ukay');
    expect(email.text).toContain('Your event photos match a different event.');
    expect(email.text).toContain("Visitors and vendors can't find it");
    expect(email.text).toContain('support@creavent.example');
  });
});

// Ordering and payment emails (docs/event-shop/02-flows-and-pages.md §5).
describe('order emails', () => {
  const order = { ...base, url: 'http://localhost:3100/orders/1', orderNumber: 'ORD-0042', shopName: "Lola's Ukay", eventName: 'Lanang Holiday Flea' };
  const placed = { ...order, items: ['Denim jacket x 1', 'Vintage tote x 1'], subtotal: '₱1,250', acceptBy: '7:07 PM', acceptMinutes: 5 };

  it('tells the vendor about a new order, with the barangay and the deadline', async () => {
    const email = await renderEmail('order_placed', { ...placed, audience: 'vendor', dropoffBarangay: 'Buhangin' });

    expect(email.subject).toBe('New order ORD-0042: answer by 7:07 PM');
    expect(email.text).toContain('Denim jacket x 1');
    expect(email.text).toContain('Buhangin');
    expect(email.text).toContain("Answer by 7:07 PM. After that the order is missed and can't be accepted.");
    expect(email.text).not.toMatch(/cancel/i);
    expect(email.text).toContain('Test mode. No real money moves.');
  });

  it('tells the consumer the order was sent', async () => {
    const email = await renderEmail('order_placed', { ...placed, audience: 'consumer', total: '₱1,330' });

    expect(email.subject).toBe("Order ORD-0042 sent to Lola's Ukay");
    expect(email.text).toContain("Lola's Ukay has until 7:07 PM to accept.");
    expect(email.text).toContain('₱1,330');
  });

  it('asks the consumer to pay by pay_by, in test mode', async () => {
    const email = await renderEmail('order_accepted', { ...order, total: '₱1,330', payBy: '7:15 PM' });

    expect(email.subject).toBe("Lola's Ukay accepted ORD-0042: pay by 7:15 PM");
    expect(email.text).toContain("Pay by 7:15 PM to confirm your order. If you don't, it ends and nothing is charged.");
    expect(email.text).toContain('Pay ₱1,330');
    expect(email.text).toContain(order.url);
    expect(email.text).toContain('Test mode');
  });

  it('sends the consumer a receipt, and tells the vendor to get it ready', async () => {
    const items = ['Denim jacket x 1', 'Vintage tote x 1'];
    const consumer = await renderEmail('order_paid', { ...order, audience: 'consumer', items, subtotal: '₱1,250', deliveryFee: '₱65', total: '₱1,315', method: 'Maya Wallet', paidAt: '2026-12-19T11:09:00.000Z' });
    expect(consumer.subject).toBe('Payment received for ORD-0042');
    expect(consumer.text).toContain('₱1,315');
    expect(consumer.text).toContain('Maya Wallet (test)');
    expect(consumer.text).toContain('7:09');
    expect(consumer.text).toContain("We're booking a rider.");
    expect(consumer.text).toContain('Test mode');

    const vendor = await renderEmail('order_paid', { ...order, audience: 'vendor', items, slotLabel: 'B-04', vendorAmount: '₱1,125' });
    expect(vendor.subject).toBe('ORD-0042 is paid: get it ready');
    expect(vendor.text).toContain('Vintage tote x 1');
    expect(vendor.text).toContain('A rider will pick it up at B-04.');
    expect(vendor.text).toContain("You'd receive ₱1,125. Test mode: nothing is paid out.");
    expect(vendor.text).toContain('Test mode');
  });

  it('words a payment that ran out of time for each side', async () => {
    const consumer = await renderEmail('order_payment_expired', { ...order, audience: 'consumer', payBy: '7:15 PM' });
    expect(consumer.subject).toBe('Time to pay for ORD-0042 ran out');
    expect(consumer.text).toContain('The order ended at 7:15 PM. Nothing was charged.');
    const vendor = await renderEmail('order_payment_expired', { ...order, audience: 'vendor', payBy: '7:15 PM' });
    expect(vendor.subject).toBe("ORD-0042 wasn't paid");
    expect(vendor.text).toContain("The customer didn't pay by 7:15 PM. Put the items back.");
  });

  it('tells staff about a payment problem, with what happened', async () => {
    const email = await renderEmail('staff_alert', { name: 'Staff', url: 'http://localhost:3100/admin', supportEmail: base.supportEmail, reason: 'late_payment', orderNumbers: ['ORD-0042'], shopName: "Lola's Ukay", detail: 'Paid after time ran out.' });
    expect(email.subject).toBe('Payment problem: ORD-0042');
    expect(email.text).toContain('Paid after time ran out.');
    expect(email.text).toContain("Lola's Ukay");
  });

  it('gives the decline reason and the note', async () => {
    const email = await renderEmail('order_declined', { ...order, reasonLabel: null, note: 'Only the blue one is left.', shopUrl: 'http://localhost:3100/events/x/shop/lolas-ukay' });

    expect(email.subject).toBe("Lola's Ukay can't take ORD-0042");
    expect(email.text).toContain("Note from Lola's Ukay: Only the blue one is left.");
    expect(email.text).toContain('Nothing was charged.');
  });

  it('words an expiry for each side', async () => {
    expect((await renderEmail('order_expired', { ...order, audience: 'consumer', acceptBy: '7:07 PM' })).subject).toBe("ORD-0042 wasn't answered in time");
    const vendor = await renderEmail('order_expired', { ...order, audience: 'vendor', acceptBy: '7:07 PM' });
    expect(vendor.subject).toBe('You missed order ORD-0042');
    expect(vendor.text).toContain('Keep Orders open with the sound on during the market.');
    expect(vendor.text).toContain('No one answered it by 7:07 PM, so it was missed.');
    const consumer = await renderEmail('order_expired', { ...order, audience: 'consumer', acceptBy: '7:07 PM' });
    expect(consumer.text).toContain("Lola's Ukay didn't answer by 7:07 PM, so the order ended. Nothing was charged.");
    // Its status is expired ("Missed", "No answer from the vendor"), never canceled.
    expect(`${vendor.text} ${consumer.text}`).not.toMatch(/cancel/i);
  });

  it('names who canceled, and asks the vendor to put accepted items back', async () => {
    const base = { ...order, items: ['Denim jacket x 1'], reason: null, wasAccepted: true };
    const byCustomer = await renderEmail('order_canceled', { ...base, audience: 'vendor', canceledBy: 'consumer' });
    expect(byCustomer.subject).toBe('ORD-0042 was canceled by the customer');
    expect(byCustomer.text).toContain('Put the items back.');

    const byVendor = await renderEmail('order_canceled', { ...base, audience: 'consumer', canceledBy: 'vendor', reason: 'Accepted by mistake' });
    expect(byVendor.subject).toBe("Lola's Ukay canceled ORD-0042");
    expect(byVendor.text).toContain('Accepted by mistake');

    const bySystem = await renderEmail('order_canceled', { ...base, audience: 'consumer', canceledBy: 'system', reason: 'The event was hidden' });
    expect(bySystem.subject).toBe('ORD-0042 was canceled');
    expect(bySystem.text).not.toContain('Put the items back.');
  });
  // Orders across booths (05 §8.2).
  it('tells the shopper the new total when one booth drops out and the rest still wait for payment', async () => {
    const email = await renderEmail('order_canceled', { ...order, items: ['Denim jacket x 1'], reason: 'Sold at the booth', wasAccepted: true, audience: 'consumer', canceledBy: 'vendor', newTotal: '₱680' });
    expect(email.text).toContain("Lola's Ukay canceled their part. The rest of your order still waits for payment: the new total is ₱680.");
    expect(email.text).not.toContain('Nothing was charged.');
  });

  it('tells the vendor the buyer ordered from several booths, and that one rider collects from all', async () => {
    const placedEmail = await renderEmail('order_placed', { ...placed, audience: 'vendor', boothCount: 3 });
    expect(placedEmail.text).toContain('The buyer also ordered from 2 other booths. They pay once every booth has answered.');
    const paid = await renderEmail('order_paid', { ...order, audience: 'vendor', items: ['Denim jacket x 1'], slotLabel: 'B-04', boothCount: 3 });
    expect(paid.text).toContain('One rider collects from 3 booths.');
    const one = await renderEmail('order_paid', { ...order, audience: 'vendor', items: ['Denim jacket x 1'], slotLabel: 'B-04', boothCount: 1 });
    expect(one.text).not.toContain('One rider collects');
  });

  it("tells the shopper one booth couldn't hand over, what is refunded, and that the rest still goes out", async () => {
    const email = await renderEmail('order_failed', { ...order, audience: 'consumer', reason: 'Sold out', refund: '₱450' });
    expect(email.subject).toBe("Lola's Ukay couldn't hand over part of ORD-0042");
    expect(email.text).toContain("Lola's Ukay couldn't hand over your items. ₱450 will be refunded. The rest of your order still goes out.");
    expect(email.text).toContain('This was a test payment, so no money moved.');
  });
});

// Delivery emails (docs/event-shop/02-flows-and-pages.md §5, 01-data-and-api.md §7). No phone number or
// address in a payload: the order page has Call rider.
describe('delivery emails', () => {
  const order = { ...base, url: 'http://localhost:3100/orders/1', orderNumber: 'ORD-0042', shopName: "Lola's Ukay", eventName: 'Lanang Holiday Flea' };
  const rider = { ...order, riderName: 'Juan D.', vehiclePlate: 'ABC 1234', slotLabel: 'B-04' };

  it('names the rider and plate for the consumer, and tells the vendor who to hand it to', async () => {
    const consumer = await renderEmail('delivery_rider_assigned', { ...rider, audience: 'consumer' });
    expect(consumer.subject).toBe('Your rider for ORD-0042');
    expect(consumer.text).toContain('Juan D.');
    expect(consumer.text).toContain('ABC 1234');
    expect(consumer.text).toContain(order.url);

    const vendor = await renderEmail('delivery_rider_assigned', { ...rider, audience: 'vendor' });
    expect(vendor.subject).toBe('Rider for ORD-0042: Juan D.');
    expect(vendor.text).toContain('Hand the order to this rider at B-04.');
  });

  it('leaves out the plate a courier on foot has none of', async () => {
    const email = await renderEmail('delivery_rider_assigned', { ...rider, audience: 'consumer', vehiclePlate: null });
    expect(email.text).not.toContain('Plate');
  });

  it('tells the consumer the order is on the way', async () => {
    const email = await renderEmail('delivery_picked_up', { ...rider, audience: 'consumer' });
    expect(email.subject).toBe('ORD-0042 is on the way');
    expect(email.text).toContain("Juan D. picked up your order from Lola's Ukay.");
  });

  it('says delivered, with the money breakdown for the vendor in test mode', async () => {
    const consumer = await renderEmail('order_completed', { ...order, audience: 'consumer', completedAt: '7:48 PM' });
    expect(consumer.subject).toBe('ORD-0042 was delivered');
    expect(consumer.text).toContain('Delivered at 7:48 PM.');

    const vendor = await renderEmail('order_completed', { ...order, audience: 'vendor', completedAt: '7:48 PM', subtotal: '₱1,250', commission: '₱125', vendorAmount: '₱1,125' });
    expect(vendor.text).toContain('Goods ₱1,250');
    expect(vendor.text).toContain('Creavent fee ₱125');
    expect(vendor.text).toContain("You'd receive ₱1,125");
    expect(vendor.text).toContain('Test mode');
  });

  it("gives staff's reason when an order couldn't be delivered, and tells the consumer no money moved", async () => {
    const consumer = await renderEmail('order_failed', { ...order, audience: 'consumer', reason: 'No rider found' });
    expect(consumer.subject).toBe("We couldn't deliver ORD-0042");
    expect(consumer.text).toContain('No rider found');
    expect(consumer.text).toContain('This was a test payment, so no money moved.');

    const vendor = await renderEmail('order_failed', { ...order, audience: 'vendor', reason: 'No rider found' });
    expect(vendor.text).toContain('No rider found');
    expect(vendor.text).not.toContain('This was a test payment');
  });

  it('asks staff to book a delivery, with the market, the booth, the time paid and a link to it', async () => {
    const email = await renderEmail('staff_alert', {
      url: 'http://localhost:3100/admin/deliveries/1',
      supportEmail: base.supportEmail,
      reason: 'to_book',
      orderNumbers: ['ORD-0042'],
      shopName: "Lola's Ukay",
      eventName: 'Lanang Holiday Flea',
      slotLabel: 'B-04',
      paidAt: '7:09 PM',
      detail: 'Book it in the Maxim app.',
    });
    expect(email.subject).toBe("Book a delivery: ORD-0042 from Lola's Ukay");
    expect(email.text).toContain('Lanang Holiday Flea');
    expect(email.text).toContain('B-04');
    expect(email.text).toContain('Paid 7:09 PM');
    expect(email.text).toContain('http://localhost:3100/admin/deliveries/1');
  });

  // B8: the test courier couldn't finish, so staff book it by hand (03 §8.2, 02 §5).
  it("asks staff to book a delivery the courier handed over, with the courier's reason", async () => {
    const email = await renderEmail('staff_alert', {
      url: 'http://localhost:3100/admin/deliveries/1',
      supportEmail: base.supportEmail,
      reason: 'needs_staff',
      orderNumbers: ['ORD-0042'],
      shopName: "Lola's Ukay",
      detail: 'The test courier found no rider. Book it by hand in Maxim, or close it as failed.',
    });
    expect(email.subject).toBe("Book a delivery: ORD-0042 from Lola's Ukay");
    expect(email.text).toContain('The test courier found no rider.');
    expect(email.text).toContain('http://localhost:3100/admin/deliveries/1');
  });
});
