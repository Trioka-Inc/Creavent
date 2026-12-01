import { Prisma } from '../generated/prisma/client.js';
import { orderMoney } from './order-money.js';

const d = (v: string | number) => new Prisma.Decimal(v);

// Money in an order (docs/event-shop/00-overview.md §4, 01-data-and-api.md §5.8):
// Decimals only, the commission rounded half up to the centavo.
describe('orderMoney', () => {
  it('adds the lines and the delivery fee, and takes the commission from the goods only', () => {
    const money = orderMoney([{ unitPrice: d(450), quantity: 1 }, { unitPrice: d(800), quantity: 1 }], d(80), d('0.10'));
    expect(money.lines.map((l) => l.toFixed(2))).toEqual(['450.00', '800.00']);
    expect(money.subtotal.toFixed(2)).toBe('1250.00');
    expect(money.commissionAmount.toFixed(2)).toBe('125.00');
    expect(money.total.toFixed(2)).toBe('1330.00');
  });

  it('rounds the commission half up to the centavo', () => {
    expect(orderMoney([{ unitPrice: d('333.33'), quantity: 1 }], d(0), d('0.10')).commissionAmount.toFixed(2)).toBe('33.33');
    expect(orderMoney([{ unitPrice: d('0.05'), quantity: 1 }], d(0), d('0.10')).commissionAmount.toFixed(2)).toBe('0.01');
  });

  it('has no float drift', () => {
    const money = orderMoney([{ unitPrice: d('0.10'), quantity: 3 }], d('0.20'), d('0.10'));
    expect(money.subtotal.toString()).toBe('0.3');
    expect(money.total.toString()).toBe('0.5');
  });
});
