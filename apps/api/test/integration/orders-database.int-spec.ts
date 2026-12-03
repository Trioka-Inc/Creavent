import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { createTestPrisma, resetDatabase } from './db.js';
import { createConsumer, createLiveMarket, createOrder, type LiveMarket } from './orders.js';

// The rules the database keeps for orders (docs/event-shop/01-data-and-api.md
// §2.7, §2.8, §11 orders-database): each refuses a bad row even if the app
// let one through.
describe('orders database rules', () => {
  let prisma: PrismaClient;
  let market: LiveMarket;
  let consumerId: string;

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    market = await createLiveMarket(prisma);
    consumerId = (await createConsumer(prisma)).user.id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function refused(id: string, sql: string, table = 'orders') {
    await expect(prisma.$executeRawUnsafe(`UPDATE ${table} SET ${sql} WHERE id = '${id}'`)).rejects.toThrow(/check constraint/);
  }

  it('keeps the money adding up', async () => {
    const { id, marketOrderId } = await createOrder(prisma, market, consumerId);
    await refused(id, 'commission_amount = 1300');
    await refused(id, 'subtotal = 0, commission_amount = 0');
    await refused(id, 'commission_rate = 1');
    // The fee and its distance sit on the market order (05 §4.1).
    await refused(marketOrderId, 'delivery_distance_km = -1', 'market_orders');
    await refused(marketOrderId, 'delivery_fee = -1', 'market_orders');
  });

  it('has a decline reason exactly when declined, and a note for "other"', async () => {
    const placed = await createOrder(prisma, market, consumerId);
    await refused(placed.id, "decline_reason = 'out_of_stock'");
    const declined = await createOrder(prisma, market, (await createConsumer(prisma)).user.id, { status: 'declined' });
    await refused(declined.id, 'decline_reason = NULL');
    await refused(declined.id, "decline_reason = 'other', decline_note = NULL");
    await expect(prisma.$executeRawUnsafe(`UPDATE orders SET decline_reason = 'other', decline_note = 'Only the blue one is left' WHERE id = '${declined.id}'`)).resolves.toBe(1);
  });

  it('says who canceled exactly when canceled', async () => {
    const placed = await createOrder(prisma, market, consumerId);
    await refused(placed.id, "canceled_by = 'consumer'");
    await refused(placed.id, "status = 'canceled'");
  });

  it('keeps one waiting order per consumer per booth', async () => {
    await createOrder(prisma, market, consumerId);
    await expect(createOrder(prisma, market, consumerId)).rejects.toMatchObject({ code: 'P2002' });
    // Answered orders don't count.
    await createOrder(prisma, market, consumerId, { status: 'declined' });
  });

  it('refuses an item with a bad quantity or total', async () => {
    const { id } = await createOrder(prisma, market, consumerId);
    const item = await prisma.orderItem.findFirstOrThrow({ where: { orderId: id } });
    for (const sql of ['quantity = 0, line_total = 0', 'quantity = 21, line_total = 9450', 'line_total = 451', 'unit_price = 0, line_total = 0']) {
      await expect(prisma.$executeRawUnsafe(`UPDATE order_items SET ${sql} WHERE id = '${item.id}'`)).rejects.toThrow(/check constraint/);
    }
  });
});
