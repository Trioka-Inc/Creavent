import { Prisma } from '../generated/prisma/client.js';

// Money in an order (docs/event-shop/00-overview.md §4, 01-data-and-api.md §5.8).
// Decimals only. Prices always come from the database, never the request.
export function orderMoney(items: { unitPrice: Prisma.Decimal; quantity: number }[], deliveryFee: Prisma.Decimal, commissionRate: Prisma.Decimal) {
  const lines = items.map((i) => i.unitPrice.mul(i.quantity));
  const subtotal = lines.reduce((sum, l) => sum.add(l), new Prisma.Decimal(0));
  return {
    lines,
    subtotal,
    commissionAmount: subtotal.mul(commissionRate).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP),
    total: subtotal.add(deliveryFee),
  };
}
