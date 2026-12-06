import { appConfig, assertOrderConfig, assertPaymentsTestMode, deliveryFeeConfig } from './config.js';

// The beta's switch for the event shop (docs/beta-plan.md, step 1): off unless set to exactly true.
describe('eventShopEnabled', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    [undefined, false],
    ['', false],
    ['false', false],
    ['TRUE', false],
    ['1', false],
    ['true', true],
  ])('reads EVENT_SHOP_ENABLED=%j as %j', (value, enabled) => {
    vi.stubEnv('EVENT_SHOP_ENABLED', value);
    expect(appConfig().eventShopEnabled).toBe(enabled);
  });
});

// Values that stop the API and worker at start (docs/event-shop/01-data-and-api.md §8).
describe('assertOrderConfig', () => {
  it('passes the defaults', () => {
    expect(() => assertOrderConfig(appConfig())).not.toThrow();
  });

  it('has the payment window of 00 §4 and every admin for staff alerts by default', () => {
    expect(appConfig()).toMatchObject({ orderPayMinutes: 10, orderPayExtensionMinutes: 5, staffAlertEmails: [] });
  });

  it('refuses an empty DELIVERY_AREA_CITIES', () => {
    expect(() => assertOrderConfig({ ...appConfig(), deliveryAreaCities: [] })).toThrow('DELIVERY_AREA_CITIES needs at least one city');
  });

  it("refuses Maya's production API at start", () => {
    expect(() => assertOrderConfig({ ...appConfig(), mayaApiBase: 'https://pg.maya.ph' })).toThrow("Maya's production API");
  });

  it('keeps the per-address sign-in limits as they are by default', () => {
    expect(appConfig().authIpLimitMultiplier).toBe(1);
  });

  it.each([0, 1.5, 21, NaN])('refuses AUTH_IP_LIMIT_MULTIPLIER=%j', (authIpLimitMultiplier) => {
    expect(() => assertOrderConfig({ ...appConfig(), authIpLimitMultiplier })).toThrow('AUTH_IP_LIMIT_MULTIPLIER must be a whole number from 1 to 20');
  });

  it('never stops the app for a bad delivery fee value', () => {
    expect(() => assertOrderConfig({ ...appConfig(), deliveryPerKm: '', deliveryRoadFactor: '0.5', deliveryMaxKm: '1' })).not.toThrow();
  });
});

// The prototype never takes real money (docs/event-shop/03-payments-and-delivery.md §2.7, §10.5).
describe('assertPaymentsTestMode', () => {
  it.each(['live', '', 'TEST'])('refuses PAYMENTS_MODE=%j', (paymentsMode) => {
    expect(() => assertPaymentsTestMode({ ...appConfig(), paymentsMode })).toThrow('PAYMENTS_MODE must be test');
  });

  it('pins the sandbox API by default', () => {
    vi.stubEnv('MAYA_API_BASE', undefined);
    expect(appConfig().mayaApiBase).toBe('https://pg-sandbox.paymaya.com');
    vi.unstubAllEnvs();
    expect(() => assertPaymentsTestMode(appConfig())).not.toThrow();
  });

  it.each(['https://pg.maya.ph', 'https://pg.paymaya.com', 'https://PG.MAYA.PH/', 'https://pg.paymaya.com/checkout/v1'])("refuses Maya's production API %j by name", (mayaApiBase) => {
    expect(() => assertPaymentsTestMode({ ...appConfig(), mayaApiBase })).toThrow("MAYA_API_BASE is Maya's production API");
  });

  it.each(['http://pg-sandbox.paymaya.com', 'https://pg-sandbox.paymaya.com.example.com', 'https://evil.example/pg-sandbox.paymaya.com', 'https://user@pg-sandbox.paymaya.com', 'not a url', 'http://10.0.0.5:4010'])(
    'refuses any other API base, %j',
    (mayaApiBase) => {
      expect(() => assertPaymentsTestMode({ ...appConfig(), mayaApiBase })).toThrow('MAYA_API_BASE must be https://pg-sandbox.paymaya.com');
    },
  );

  it('allows a loopback address, for the local fake Maya of the end-to-end test', () => {
    for (const mayaApiBase of ['http://127.0.0.1:4010', 'http://localhost:4010']) expect(() => assertPaymentsTestMode({ ...appConfig(), mayaApiBase })).not.toThrow();
  });

  it('refuses a loopback address in production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    try {
      expect(() => assertPaymentsTestMode({ ...appConfig(), mayaApiBase: 'http://127.0.0.1:4010' })).toThrow('MAYA_API_BASE must be');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it.each([
    ['mayaPublicKey', 'MAYA_PUBLIC_KEY', 'sk-abc'],
    ['mayaPublicKey', 'MAYA_PUBLIC_KEY', 'pk_live_abc'],
    ['mayaSecretKey', 'MAYA_SECRET_KEY', 'pk-abc'],
    ['mayaSecretKey', 'MAYA_SECRET_KEY', 'sk-ab c'],
  ] as const)('refuses a %s of the wrong shape (%s=%j)', (field, key, value) => {
    expect(() => assertPaymentsTestMode({ ...appConfig(), [field]: value })).toThrow(key);
  });

  it('passes keys of the sandbox shape, with spaces trimmed, and unset ones (local runs start without Maya)', () => {
    expect(() => assertPaymentsTestMode({ ...appConfig(), mayaPublicKey: ' pk-Abc123 ', mayaSecretKey: 'sk-Xyz789' })).not.toThrow();
    expect(() => assertPaymentsTestMode({ ...appConfig(), mayaPublicKey: '', mayaSecretKey: '' })).not.toThrow();
  });

  it('defaults to test mode', () => {
    vi.stubEnv('PAYMENTS_MODE', undefined);
    expect(appConfig().paymentsMode).toBe('test');
    vi.unstubAllEnvs();
  });
});

// Missing fee config never stops the app: it only turns ordering off (00-overview.md §4, 01 §8).
describe('deliveryFeeConfig', () => {
  it('parses the 00-overview starting values by default', () => {
    const result = deliveryFeeConfig(appConfig());

    expect(result.available).toBe(true);
    if (!result.available) return;
    expect(Object.fromEntries(Object.entries(result.config).map(([key, value]) => [key, value.toString()]))).toEqual({
      baseFee: '50',
      baseKm: '2',
      perKm: '7',
      roadFactor: '1.4',
      minFee: '50',
      maxKm: '15',
      roundTo: '5',
    });
  });

  const keys = [
    ['deliveryBaseFee', 'DELIVERY_BASE_FEE'],
    ['deliveryBaseKm', 'DELIVERY_BASE_KM'],
    ['deliveryPerKm', 'DELIVERY_PER_KM'],
    ['deliveryRoadFactor', 'DELIVERY_ROAD_FACTOR'],
    ['deliveryMinFee', 'DELIVERY_MIN_FEE'],
    ['deliveryMaxKm', 'DELIVERY_MAX_KM'],
    ['deliveryRoundTo', 'DELIVERY_ROUND_TO'],
  ] as const;

  it.each(keys.flatMap(([field, key]) => ['', '0', '-1', 'abc', '1e3', 'Infinity'].map((value) => [key, value, field] as const)))(
    'is unavailable when %s is %j, and names it',
    (key, value, field) => {
      const result = deliveryFeeConfig({ ...appConfig(), [field]: value });

      expect(result.available).toBe(false);
      expect(!result.available && result.reasons.join(' ')).toContain(key);
    },
  );

  it('is unavailable when DELIVERY_ROAD_FACTOR is below 1', () => {
    expect(deliveryFeeConfig({ ...appConfig(), deliveryRoadFactor: '0.99' })).toEqual({ available: false, reasons: ['DELIVERY_ROAD_FACTOR must be at least 1'] });
  });

  it('is unavailable when DELIVERY_MAX_KM is not above DELIVERY_BASE_KM', () => {
    expect(deliveryFeeConfig({ ...appConfig(), deliveryMaxKm: '2' })).toEqual({ available: false, reasons: ['DELIVERY_MAX_KM must be above DELIVERY_BASE_KM'] });
  });

  it('is unavailable when DELIVERY_MAX_KM is 10,000 or more (delivery_distance_km is numeric(6,2))', () => {
    expect(deliveryFeeConfig({ ...appConfig(), deliveryMaxKm: '10000' })).toEqual({ available: false, reasons: ['DELIVERY_MAX_KM must be below 10000'] });
    expect(deliveryFeeConfig({ ...appConfig(), deliveryMaxKm: '9999.99' }).available).toBe(true);
  });

  it('names every bad key at once', () => {
    const result = deliveryFeeConfig({ ...appConfig(), deliveryBaseFee: '', deliveryRoundTo: '0' });

    expect(result).toEqual({ available: false, reasons: ['DELIVERY_BASE_FEE must be a number above 0', 'DELIVERY_ROUND_TO must be a number above 0'] });
  });

  it('reads the environment, with spaces trimmed', () => {
    vi.stubEnv('DELIVERY_PER_KM', ' 8.5 ');
    const result = deliveryFeeConfig(appConfig());
    vi.unstubAllEnvs();

    expect(result.available && result.config.perKm.toString()).toBe('8.5');
  });
});

// Ordering keys (docs/event-shop/01-data-and-api.md §8).
describe('assertOrderConfig, ordering', () => {
  const bad = (overrides: Partial<ReturnType<typeof appConfig>>) => () => assertOrderConfig({ ...appConfig(), ...overrides });

  it('refuses minutes out of range or not whole', () => {
    for (const orderAcceptMinutes of [0, 61, 2.5, Number.NaN]) expect(bad({ orderAcceptMinutes })).toThrow('ORDER_ACCEPT_MINUTES');
    for (const orderCutoffMinutes of [-1, 241, 1.5]) expect(bad({ orderCutoffMinutes })).toThrow('ORDER_CUTOFF_MINUTES');
    expect(bad({ orderCutoffMinutes: 0 })).not.toThrow();
    for (const orderPayMinutes of [0, 46, 1.5]) expect(bad({ orderPayMinutes })).toThrow('ORDER_PAY_MINUTES');
    for (const orderPayExtensionMinutes of [-1, 16, 0.5]) expect(bad({ orderPayExtensionMinutes })).toThrow('ORDER_PAY_EXTENSION_MINUTES');
    expect(bad({ orderPayMinutes: 1, orderPayExtensionMinutes: 0 })).not.toThrow();
  });

  it('refuses a commission rate below 0, from 1 up, or with more than 4 places', () => {
    for (const orderCommissionRate of ['-0.1', '1', '0.12345', 'ten', '']) expect(bad({ orderCommissionRate })).toThrow('ORDER_COMMISSION_RATE');
    expect(bad({ orderCommissionRate: '0' })).not.toThrow();
    expect(bad({ orderCommissionRate: '0.1234' })).not.toThrow();
  });

  it('refuses an unknown delivery provider, and the reserved one with its reason', () => {
    expect(bad({ deliveryProvider: 'lalamove' })).toThrow('DELIVERY_PROVIDER must be test_courier, staff_maxim or grabexpress');
    expect(bad({ deliveryProvider: 'maxim_business' })).toThrow('maxim_business is reserved and not built yet');
    expect(bad({ deliveryProvider: 'grabexpress' })).not.toThrow();
    expect(bad({ deliveryProvider: 'staff_maxim' })).not.toThrow();
  });

  // B8 (03 §3.8): the prototype is test-only, so the test courier is the default.
  it('uses the test courier unless DELIVERY_PROVIDER says otherwise, one step a minute', () => {
    const saved = { provider: process.env.DELIVERY_PROVIDER, step: process.env.TEST_COURIER_STEP_SECONDS };
    delete process.env.DELIVERY_PROVIDER;
    delete process.env.TEST_COURIER_STEP_SECONDS;
    try {
      expect(appConfig()).toMatchObject({ deliveryProvider: 'test_courier', testCourierStepSeconds: 60 });
      expect(() => assertOrderConfig(appConfig())).not.toThrow();
    } finally {
      if (saved.provider !== undefined) process.env.DELIVERY_PROVIDER = saved.provider;
      if (saved.step !== undefined) process.env.TEST_COURIER_STEP_SECONDS = saved.step;
    }
  });

  it('refuses a test courier step that is not a whole number of seconds from 1 to 3600', () => {
    for (const testCourierStepSeconds of [0, 3601, 1.5, Number.NaN]) expect(bad({ testCourierStepSeconds })).toThrow('TEST_COURIER_STEP_SECONDS');
    expect(bad({ testCourierStepSeconds: 1 })).not.toThrow();
  });

  it('refuses the test courier outside test mode', () => {
    expect(bad({ deliveryProvider: 'test_courier', paymentsMode: 'live' })).toThrow('DELIVERY_PROVIDER: test_courier runs in test mode only');
  });

  it('names every bad key at once', () => {
    expect(bad({ orderAcceptMinutes: 0, deliveryProvider: 'x' })).toThrow(/ORDER_ACCEPT_MINUTES[\s\S]*DELIVERY_PROVIDER/);
  });
});
