import { grabCanCancel, grabExpress, grabStatus, grabWebhookAuthorized, parseGrabWebhook } from './grabexpress.js';
import type { DeliveryJob } from './provider.js';

// Every shape below follows https://developer.grab.com/docs/grab-express/ (03-payments-and-delivery.md §7).
const SANDBOX = 'https://partner-api.grab.com/grab-express-sandbox';
const TOKEN_URL = 'https://partner-api.grab.com/grabid/v1/oauth2/token';

const job: DeliveryJob = {
  deliveryId: 'del_1',
  orderReference: 'ORD-0001',
  attempt: 1,
  pickup: {
    name: 'Tiangge Finds',
    contactName: 'Lola Reyes Cruz',
    phone: '+639000000001',
    addressLine: 'Sample Flea Grounds, Lot 4 Sample Road',
    barangay: null,
    city: 'Davao City',
    latitude: 7.073112,
    longitude: 125.612845,
    keywords: 'Sample Flea Grounds, booth A-12',
    note: 'Booth A-12, near the main gate. Ask for Lola.',
  },
  dropoff: {
    name: 'Ana Santos',
    contactName: 'Ana Santos',
    phone: '+639000000002',
    addressLine: '12 Example Street',
    barangay: 'Sample Barangay',
    city: 'Davao City',
    latitude: 7.095501,
    longitude: 125.601234,
    keywords: 'Blue gate beside the chapel',
    note: '',
  },
  items: [
    { name: 'Woven tote', quantity: 2 },
    { name: 'Clay mug', quantity: 1 },
  ],
  stops: [{ shopName: 'Tiangge Finds', slotLabel: 'A-12', vendorName: 'Lola Reyes Cruz', vendorPhone: '+639000000001', items: [{ name: 'Woven tote', quantity: 2 }, { name: 'Clay mug', quantity: 1 }] }],
  goodsValue: '1250.00',
};

const origin = { address: 'Sample Flea Grounds, Lot 4 Sample Road, Davao City', keywords: 'Sample Flea Grounds, booth A-12', cityCode: 'DVO', coordinates: { latitude: 7.073112, longitude: 125.612845 } };
const destination = { address: '12 Example Street, Davao City', keywords: 'Blue gate beside the chapel', cityCode: 'DVO', coordinates: { latitude: 7.095501, longitude: 125.601234 } };
const packages = (name: string) => [{ name, description: '2 x Woven tote, 1 x Clay mug', quantity: 1, price: 1250, dimensions: { height: 0, width: 0, depth: 0, weight: 0 } }];

const tokenResponse = { access_token: 'token-1', token_type: 'Bearer', expires_in: 604799 };

const quoteResponse = {
  quotes: [
    {
      service: { id: 0, type: 'INSTANT', name: 'GrabExpress' },
      currency: { code: 'PHP', symbol: '₱', exponent: 2 },
      amount: 49,
      estimatedTimeline: { pickup: '2026-11-29T07:35:05Z', dropoff: '2026-11-29T07:55:28Z' },
      distance: 3571,
    },
  ],
  origin,
  destination,
  packages: [{ ...packages('Creavent order')[0], dimensions: {} }],
};

const createResponse = {
  deliveryID: 'IN-2-0BTPB1C1G8IL6W72ZHK8',
  merchantOrderID: 'ORD-0001-1',
  paymentMethod: 'CASHLESS',
  quote: { ...quoteResponse.quotes[0], origin, destination, packages: quoteResponse.packages },
  sender: { firstName: 'Lola', lastName: 'Reyes Cruz', companyName: 'Tiangge Finds', phone: '639000000001', smsEnabled: false },
  recipient: { firstName: 'Ana', lastName: 'Santos', phone: '639000000002', smsEnabled: false },
  status: 'ALLOCATING',
  trackingURL: '',
  courier: null,
  timeline: null,
  schedule: null,
  cashOnDelivery: null,
  invoiceNo: '',
  pickupPin: '2354',
  advanceInfo: null,
};

const detailsResponse = {
  ...createResponse,
  status: 'PICKING_UP',
  trackingURL: 'https://example.com/tracking/IN-2-0BTPB1C1G8IL6W72ZHK8',
  courier: {
    name: 'Johanan',
    phone: '639000000999',
    pictureURL: 'https://example.com/driver.jpg',
    rating: 4.9,
    coordinates: { latitude: 7.08, longitude: 125.61 },
    vehicle: { licensePlate: 'ABC 1234', model: 'Honda Click', physicalVehicleType: 'BIKE' },
  },
  timeline: { create: '2026-11-29T07:30:00Z', allocate: '2026-11-29T07:33:03Z' },
  advanceInfo: null,
};

// The Tracking Webhook example on Grab's page, as given.
const webhookPayload = {
  deliveryID: 'IN-2-00D2CEBYCRQDKR48JYY0',
  merchantOrderID: 'G252059999',
  timestamp: 1543305706,
  status: 'FAILED',
  trackURL: 'https://example.com/tracking',
  pickupPin: '4510',
  failedReason: '5|Canceled by Grab Operator',
  sender: { name: 'Best Merchant', address: '1 IJK View, Singapore 018936', relationship: 'Office colleague' },
  recipient: { name: 'Hermin', address: '1 ABC St, Singapore 078881', relationship: 'Office colleague' },
  driver: { name: 'Johanan', phone: '6288822666888', licensePlate: 'A 3333 SYY', photoURL: 'https://somephotourl.com/sgdfb6gfd87', currentLat: 1.2345678, currentLng: 3.456789 },
};

type Reply = { status: number; body?: unknown } | Error;

describe('grabExpress (03-payments-and-delivery.md §7, sandbox only)', () => {
  const fetchMock = vi.fn();
  let replies: Map<string, Reply[]>;
  let calls: { method: string; url: string; headers: Record<string, string>; body: any; signal?: AbortSignal | null }[];

  // Answers each `METHOD url` from its queue; the last reply repeats.
  const on = (method: string, url: string, ...queue: Reply[]) => replies.set(`${method} ${url.startsWith('http') ? url : SANDBOX + url}`, queue);
  const sent = (method: string, path: string) => calls.filter((c) => c.method === method && c.url === SANDBOX + path);
  const tokenCalls = () => calls.filter((c) => c.url === TOKEN_URL);

  beforeEach(() => {
    replies = new Map();
    calls = [];
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      const method = init.method ?? 'GET';
      calls.push({ method, url, headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(init.body as string) : undefined, signal: init.signal });
      const queue = replies.get(`${method} ${url}`);
      const reply = queue && queue.length > 1 ? queue.shift() : queue?.[0];
      if (!reply) throw new Error(`No reply set for ${method} ${url}`);
      if (reply instanceof Error) throw reply;
      const body = reply.body === undefined ? null : JSON.stringify(reply.body);
      return new Response(body, { status: reply.status, headers: { 'content-type': 'application/json', 'x-grabkit-grab-requestid': 'req-123' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    on('POST', TOKEN_URL, { status: 200, body: tokenResponse });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const provider = () => grabExpress({ clientId: 'client-1', clientSecret: 'secret-1' });

  describe('OAuth token (§7.1)', () => {
    it('asks for a client-credentials token with the documented headers and body, then sends it as Bearer', async () => {
      on('POST', '/v1/deliveries/quotes', { status: 200, body: quoteResponse });

      await provider().quote(job);

      expect(tokenCalls()).toHaveLength(1);
      expect(tokenCalls()[0]).toMatchObject({
        method: 'POST',
        headers: { 'cache-control': 'no-cache', 'content-type': 'application/json' },
        body: { client_id: 'client-1', client_secret: 'secret-1', grant_type: 'client_credentials', scope: 'grab_express.partner_deliveries' },
      });
      expect(sent('POST', '/v1/deliveries/quotes')[0].headers).toMatchObject({ authorization: 'Bearer token-1', 'content-type': 'application/json' });
    });

    it('reuses the token until an hour before expires_in, then asks again', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-29T00:00:00Z'));
      on('POST', '/v1/deliveries/quotes', { status: 200, body: quoteResponse });
      const grab = provider();

      await grab.quote(job);
      await grab.quote(job);
      vi.setSystemTime(new Date(Date.parse('2026-11-29T00:00:00Z') + (604799 - 3600) * 1000 - 1));
      await grab.quote(job);
      expect(tokenCalls()).toHaveLength(1);

      vi.setSystemTime(new Date(Date.parse('2026-11-29T00:00:00Z') + (604799 - 3600) * 1000));
      await grab.quote(job);
      expect(tokenCalls()).toHaveLength(2);
    });

    it('caches a token shorter than an hour for half its life', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const start = Date.parse('2026-11-29T00:00:00Z');
      vi.setSystemTime(new Date(start));
      on('POST', TOKEN_URL, { status: 200, body: { ...tokenResponse, expires_in: 1800 } });
      on('POST', '/v1/deliveries/quotes', { status: 200, body: quoteResponse });
      const grab = provider();

      await grab.quote(job);
      vi.setSystemTime(new Date(start + 900 * 1000 - 1));
      await grab.quote(job);
      expect(tokenCalls()).toHaveLength(1);

      vi.setSystemTime(new Date(start + 900 * 1000));
      await grab.quote(job);
      expect(tokenCalls()).toHaveLength(2);
    });

    it('gives a quote one 8-second deadline across the token request, the call and its 401 retry (03 §3.3)', async () => {
      const timeout = vi.spyOn(AbortSignal, 'timeout');
      on('POST', TOKEN_URL, { status: 200, body: tokenResponse }, { status: 200, body: { ...tokenResponse, access_token: 'token-2' } });
      on('POST', '/v1/deliveries/quotes', { status: 401, body: { message: 'Unauthorized' } }, { status: 200, body: quoteResponse });

      await provider().quote(job);

      expect(timeout.mock.calls).toEqual([[8_000]]);
      expect(calls).toHaveLength(4);
      for (const call of calls) expect(call.signal).toBe(timeout.mock.results[0].value);
      timeout.mockRestore();
    });

    it('on a 401 gets a new token and retries once', async () => {
      on('POST', TOKEN_URL, { status: 200, body: tokenResponse }, { status: 200, body: { ...tokenResponse, access_token: 'token-2' } });
      on('POST', '/v1/deliveries/quotes', { status: 401, body: { message: 'Unauthorized' } }, { status: 200, body: quoteResponse });

      expect(await provider().quote(job)).toMatchObject({ outcome: 'quoted' });
      expect(tokenCalls()).toHaveLength(2);
      expect(sent('POST', '/v1/deliveries/quotes').map((c) => c.headers.authorization)).toEqual(['Bearer token-1', 'Bearer token-2']);
    });

    it('refuses to call Grab without credentials', async () => {
      await expect(grabExpress({ clientId: '', clientSecret: '' }).quote(job)).rejects.toThrow('Set GRABEXPRESS_CLIENT_ID and GRABEXPRESS_CLIENT_SECRET');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it.each<[string, Reply]>([
      ['a token answer that is not JSON', { status: 200, body: undefined }],
      ['a token answer without access_token', { status: 200, body: { token_type: 'Bearer', expires_in: 604799 } }],
      ['a token answer without expires_in', { status: 200, body: { access_token: 'token-1', token_type: 'Bearer' } }],
    ])('treats %s as nothing sent: book retries, and never creates', async (_, reply) => {
      on('POST', TOKEN_URL, reply);

      expect(await provider().book(job)).toMatchObject({ outcome: 'retry' });
      expect(calls.filter((c) => c.url !== TOKEN_URL)).toHaveLength(0);
    });

    it('treats missing credentials as nothing sent: book retries, and never creates', async () => {
      expect(await grabExpress({ clientId: '', clientSecret: '' }).book(job)).toMatchObject({ outcome: 'retry' });
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('quote: POST /v1/deliveries/quotes (§7.2)', () => {
    it('never sends an empty package description (Grab requires one): with no item lines it repeats the name', async () => {
      on('POST', '/v1/deliveries/quotes', { status: 200, body: quoteResponse });

      await provider().quote({ ...job, items: [] });

      expect(sent('POST', '/v1/deliveries/quotes')[0].body.packages[0]).toMatchObject({ name: 'Creavent order', description: 'Creavent order' });
    });

    it('sends one INSTANT BIKE package with zero dimensions, Davao city codes and both pins', async () => {
      on('POST', '/v1/deliveries/quotes', { status: 200, body: quoteResponse });

      await provider().quote(job);

      expect(sent('POST', '/v1/deliveries/quotes')[0].body).toEqual({ serviceType: 'INSTANT', vehicleType: 'BIKE', packages: packages('Creavent order'), origin, destination });
    });

    it("answers the INSTANT quote's amount in pesos, basis courier_quote", async () => {
      on('POST', '/v1/deliveries/quotes', { status: 200, body: quoteResponse });

      expect(await provider().quote(job)).toEqual({ outcome: 'quoted', amount: '49.00', currency: 'PHP', basis: 'courier_quote' });
    });

    it('answers a courier refusal (a 4xx such as "Distance SLA Exceeded") as refused', async () => {
      on('POST', '/v1/deliveries/quotes', { status: 400, body: { message: 'Distance SLA Exceeded' } });

      expect(await provider().quote(job)).toEqual({ outcome: 'refused', reason: expect.stringContaining('Distance SLA Exceeded') });
    });

    it.each([undefined, null, 'eleven'])('throws on an INSTANT quote whose amount is %j, never quoting NaN', async (amount) => {
      on('POST', '/v1/deliveries/quotes', { status: 200, body: { ...quoteResponse, quotes: [{ ...quoteResponse.quotes[0], amount }] } });

      await expect(provider().quote(job)).rejects.toThrow('amount');
    });

    it.each([429, 500, 503])('throws on %d, so the caller answers 503', async (status) => {
      on('POST', '/v1/deliveries/quotes', { status, body: { message: 'Try later' } });

      await expect(provider().quote(job)).rejects.toThrow(String(status));
    });
  });

  describe('book: POST /v1/deliveries (§7.3)', () => {
    it('sends the documented body: the order reference and attempt as merchantOrderID, cashless, sender pays, phones without +', async () => {
      on('POST', '/v1/deliveries', { status: 200, body: createResponse });

      await provider().book(job);

      expect(sent('POST', '/v1/deliveries')[0].body).toEqual({
        merchantOrderID: 'ORD-0001-1',
        serviceType: 'INSTANT',
        vehicleType: 'BIKE',
        paymentMethod: 'CASHLESS',
        payer: 'SENDER',
        highValue: false,
        packages: packages('Order ORD-0001'),
        origin,
        destination,
        sender: { firstName: 'Lola', lastName: 'Reyes Cruz', companyName: 'Tiangge Finds', phone: '639000000001', smsEnabled: false, instruction: 'Booth A-12, near the main gate. Ask for Lola.' },
        recipient: { firstName: 'Ana', lastName: 'Santos', phone: '639000000002', smsEnabled: false },
      });
    });

    it('maps the create response onto the delivery: Grab deliveryID, fare, booked, and the request id for the log', async () => {
      on('POST', '/v1/deliveries', { status: 200, body: createResponse });

      expect(await provider().book(job)).toEqual({
        outcome: 'booked',
        update: {
          status: 'booked',
          externalRef: 'IN-2-0BTPB1C1G8IL6W72ZHK8',
          fareAmount: '49.00',
          providerStatus: 'ALLOCATING',
          raw: { requestId: 'req-123', status: 200, body: createResponse },
        },
      });
    });

    it('leaves the fare out when the create response has no amount, rather than storing 0.00', async () => {
      on('POST', '/v1/deliveries', { status: 200, body: { ...createResponse, quote: { ...createResponse.quote, amount: null } } });

      const result = await provider().book(job);

      expect(result.outcome).toBe('booked');
      expect(result.outcome === 'booked' && result.update).not.toHaveProperty('fareAmount');
    });

    it.each([
      [400, 'City not supported'],
      [403, 'Forbidden'],
      [409, 'Unable to create a delivery'],
    ])('hands a %d to staff without retrying or canceling', async (status, message) => {
      on('POST', '/v1/deliveries', { status, body: { message } });

      expect(await provider().book(job)).toMatchObject({ outcome: 'needs_staff', error: expect.stringContaining(message) });
      expect(sent('POST', '/v1/deliveries')).toHaveLength(1);
      expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(0);
    });

    it('hands a second 401 to staff', async () => {
      on('POST', '/v1/deliveries', { status: 401, body: { message: 'Unauthorized' } });

      expect(await provider().book(job)).toMatchObject({ outcome: 'needs_staff' });
      expect(sent('POST', '/v1/deliveries')).toHaveLength(2);
      expect(tokenCalls()).toHaveLength(2);
    });

    it('retries a 429 later: Grab did not take the request', async () => {
      on('POST', '/v1/deliveries', { status: 429, body: { message: 'Too many requests' } });

      expect(await provider().book(job)).toMatchObject({ outcome: 'retry' });
      expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(0);
    });

    it('retries when the token request fails: nothing was sent to Grab', async () => {
      on('POST', TOKEN_URL, { status: 500, body: { message: 'down' } });

      expect(await provider().book(job)).toMatchObject({ outcome: 'retry' });
      expect(sent('POST', '/v1/deliveries')).toHaveLength(0);
    });

    describe('never books twice: an unclear outcome cancels by merchant order id first', () => {
      const unclear: [string, Reply][] = [
        ['a 500', { status: 500, body: { message: 'Internal Server Error' } }],
        ['a 503', { status: 503, body: { message: 'Service Unavailable' } }],
        ['a 504', { status: 504, body: { message: 'Gateway Timeout' } }],
        ['a timeout', new DOMException('The operation was aborted due to timeout', 'TimeoutError')],
        ['a reset connection', new TypeError('fetch failed')],
      ];

      it.each(unclear)('after %s, a 404 (nothing was booked) means retry', async (_, reply) => {
        on('POST', '/v1/deliveries', reply);
        on('DELETE', '/v1/merchant/deliveries/ORD-0001-1', { status: 404, body: { message: 'Invalid OrderID' } });

        expect(await provider().book(job)).toMatchObject({ outcome: 'retry' });
        expect(sent('POST', '/v1/deliveries')).toHaveLength(1);
        expect(sent('DELETE', '/v1/merchant/deliveries/ORD-0001-1')).toHaveLength(1);
      });

      it('after a 500, a 204 (a stray booking existed and is now canceled) means retry', async () => {
        on('POST', '/v1/deliveries', { status: 500 });
        on('DELETE', '/v1/merchant/deliveries/ORD-0001-1', { status: 204 });

        expect(await provider().book(job)).toMatchObject({ outcome: 'retry' });
      });

      it.each<[string, Reply]>([
        ['a 409 (the parcel is processed)', { status: 409, body: { message: 'Can not cancel when the parcel is processed' } }],
        ['a 500', { status: 500 }],
        ['a failed connection', new TypeError('fetch failed')],
      ])('after a 500, a cancel answered with %s goes to staff', async (_, cancelReply) => {
        on('POST', '/v1/deliveries', { status: 500 });
        on('DELETE', '/v1/merchant/deliveries/ORD-0001-1', cancelReply);

        expect(await provider().book(job)).toMatchObject({ outcome: 'needs_staff', error: expect.stringContaining('ORD-0001-1') });
        expect(sent('POST', '/v1/deliveries')).toHaveLength(1);
      });

      it('makes the next attempt with its own merchant order id, so a cancel targets one attempt', async () => {
        on('POST', '/v1/deliveries', { status: 200, body: { ...createResponse, merchantOrderID: 'ORD-0001-2' } });

        await provider().book({ ...job, attempt: 2 });

        expect(sent('POST', '/v1/deliveries')[0].body.merchantOrderID).toBe('ORD-0001-2');
      });

      it('treats a success without a deliveryID as unclear', async () => {
        on('POST', '/v1/deliveries', { status: 200, body: {} });
        on('DELETE', '/v1/merchant/deliveries/ORD-0001-1', { status: 404 });

        expect(await provider().book(job)).toMatchObject({ outcome: 'retry' });
        expect(sent('DELETE', '/v1/merchant/deliveries/ORD-0001-1')).toHaveLength(1);
      });
    });
  });

  describe('refresh: GET /v1/deliveries/{deliveryID} (§7.4)', () => {
    it('maps the status, rider, plate, tracking link and fare', async () => {
      on('GET', '/v1/deliveries/IN-2-0BTPB1C1G8IL6W72ZHK8', { status: 200, body: detailsResponse });

      expect(await provider().refresh('IN-2-0BTPB1C1G8IL6W72ZHK8')).toEqual({
        status: 'rider_assigned',
        riderName: 'Johanan',
        riderPhone: '639000000999',
        vehiclePlate: 'ABC 1234',
        trackingUrl: 'https://example.com/tracking/IN-2-0BTPB1C1G8IL6W72ZHK8',
        fareAmount: '49.00',
        providerStatus: 'PICKING_UP',
        providerEventId: 'refresh:PICKING_UP',
        raw: { requestId: 'req-123', status: 200, body: detailsResponse },
      });
    });

    it("keeps the failure reason, and leaves rider fields alone when there's no courier", async () => {
      const failed = { ...detailsResponse, status: 'FAILED', courier: null, trackingURL: '', advanceInfo: { failedReason: '6|Could not find driver' } };
      on('GET', '/v1/deliveries/IN-2-0BTPB1C1G8IL6W72ZHK8', { status: 200, body: failed });

      const update = await provider().refresh('IN-2-0BTPB1C1G8IL6W72ZHK8');

      expect(update).toMatchObject({ status: 'needs_staff', error: '6|Could not find driver', providerStatus: 'FAILED' });
      expect(update).not.toHaveProperty('riderName');
      expect(update).not.toHaveProperty('trackingUrl');
    });

    it('throws on an error so the job logs it and moves on', async () => {
      on('GET', '/v1/deliveries/IN-2-0BTPB1C1G8IL6W72ZHK8', { status: 429, body: { message: 'Too many requests' } });

      await expect(provider().refresh('IN-2-0BTPB1C1G8IL6W72ZHK8')).rejects.toThrow('429');
    });
  });

  describe('cancel: DELETE /v1/deliveries/{deliveryID} (§7.4)', () => {
    it('answers canceled on 204', async () => {
      on('DELETE', '/v1/deliveries/IN-2-0BTPB1C1G8IL6W72ZHK8', { status: 204 });

      expect(await provider().cancel('IN-2-0BTPB1C1G8IL6W72ZHK8')).toEqual({ canceled: true });
    });

    it.each([
      [409, 'Can not cancel when the parcel is processed'],
      [404, 'Invalid OrderID'],
    ])("trusts Grab's refusal (%d) and gives its reason", async (status, message) => {
      on('DELETE', '/v1/deliveries/IN-2-0BTPB1C1G8IL6W72ZHK8', { status, body: { message } });

      expect(await provider().cancel('IN-2-0BTPB1C1G8IL6W72ZHK8')).toEqual({ canceled: false, reason: expect.stringContaining(message) });
    });
  });

  it('only ever calls the sandbox and the token URL', async () => {
    on('POST', '/v1/deliveries/quotes', { status: 200, body: quoteResponse });
    on('POST', '/v1/deliveries', { status: 200, body: createResponse });
    on('GET', '/v1/deliveries/IN-2-0BTPB1C1G8IL6W72ZHK8', { status: 200, body: detailsResponse });
    on('DELETE', '/v1/deliveries/IN-2-0BTPB1C1G8IL6W72ZHK8', { status: 204 });
    const grab = provider();

    await grab.quote(job);
    await grab.book(job);
    await grab.refresh('IN-2-0BTPB1C1G8IL6W72ZHK8');
    await grab.cancel('IN-2-0BTPB1C1G8IL6W72ZHK8');

    for (const call of calls) expect(call.url === TOKEN_URL || call.url.startsWith(`${SANDBOX}/`)).toBe(true);
  });
});

describe('grabStatus: Grab states to delivery_status (§7.6)', () => {
  it.each([
    ['QUEUEING', 'booked'],
    ['ALLOCATING', 'booked'],
    ['PENDING_PICKUP', 'rider_assigned'],
    ['PICKING_UP', 'rider_assigned'],
    ['PENDING_DROP_OFF', 'picked_up'],
    ['IN_DELIVERY', 'picked_up'],
    ['COMPLETED', 'delivered'],
    ['IN_RETURN', 'needs_staff'],
    ['RETURNED', 'needs_staff'],
    ['FAILED', 'needs_staff'],
    ['CANCELED', 'needs_staff'],
    ['CANCELLED', 'needs_staff'],
    ['SOMETHING_NEW', null],
  ])('maps %s to %s', (status, expected) => {
    expect(grabStatus(status)).toBe(expected);
  });

  it.each(['CANCELED', 'CANCELLED'])('maps %s to canceled only when we asked for the cancel', (status) => {
    expect(grabStatus(status, true)).toBe('canceled');
  });
});

describe('grabCanCancel: the states where Grab allows a cancel (§7.4)', () => {
  it.each(['QUEUEING', 'ALLOCATING', 'PENDING_PICKUP', 'PICKING_UP'])('allows %s', (status) => {
    expect(grabCanCancel(status)).toBe(true);
  });

  it.each(['PENDING_DROP_OFF', 'IN_DELIVERY', 'IN_RETURN', 'RETURNED', 'COMPLETED', 'CANCELED', 'CANCELLED', 'FAILED', 'SOMETHING_NEW'])('refuses %s', (status) => {
    expect(grabCanCancel(status)).toBe(false);
  });
});

describe('parseGrabWebhook (§7.5)', () => {
  it("maps the documented payload, keyed for dedupe by status and timestamp", () => {
    expect(parseGrabWebhook(webhookPayload)).toEqual({
      deliveryId: 'IN-2-00D2CEBYCRQDKR48JYY0',
      merchantOrderId: 'G252059999',
      update: {
        status: 'needs_staff',
        externalRef: 'IN-2-00D2CEBYCRQDKR48JYY0',
        riderName: 'Johanan',
        riderPhone: '6288822666888',
        vehiclePlate: 'A 3333 SYY',
        trackingUrl: 'https://example.com/tracking',
        error: '5|Canceled by Grab Operator',
        providerStatus: 'FAILED',
        providerEventId: 'webhook:FAILED:1543305706',
        raw: webhookPayload,
      },
    });
  });

  it('maps a status-only update with no driver yet', () => {
    const { update } = parseGrabWebhook({ deliveryID: 'IN-2-X', merchantOrderID: 'ORD-0001-1', timestamp: 1764400000, status: 'ALLOCATING' });

    expect(update).toMatchObject({ status: 'booked', providerEventId: 'webhook:ALLOCATING:1764400000' });
    expect(update).not.toHaveProperty('riderName');
  });

  it('accepts null in the optional fields (no tracking link or driver before allocation)', () => {
    const result = parseGrabWebhook({ deliveryID: 'IN-2-X', timestamp: 1764400000, status: 'ALLOCATING', trackURL: null, failedReason: null, driver: null });

    expect(result.merchantOrderId).toBeNull();
    expect(result.update).toMatchObject({ status: 'booked', providerEventId: 'webhook:ALLOCATING:1764400000' });
    expect(result.update).not.toHaveProperty('trackingUrl');
    expect(result.update).not.toHaveProperty('riderName');
  });

  it('refuses a payload without the documented fields', () => {
    expect(() => parseGrabWebhook({ status: 'COMPLETED' })).toThrow();
  });
});

describe('grabWebhookAuthorized (§7.5: Grab sends our secret as Authorization, no signature)', () => {
  it('accepts the secret and refuses anything else', () => {
    expect(grabWebhookAuthorized('s3cret-value', 's3cret-value')).toBe(true);
    expect(grabWebhookAuthorized('s3cret-valuX', 's3cret-value')).toBe(false);
    expect(grabWebhookAuthorized('short', 's3cret-value')).toBe(false);
    expect(grabWebhookAuthorized(undefined, 's3cret-value')).toBe(false);
  });

  it('refuses every webhook while GRABEXPRESS_WEBHOOK_SECRET is empty', () => {
    expect(grabWebhookAuthorized('', '')).toBe(false);
  });
});
