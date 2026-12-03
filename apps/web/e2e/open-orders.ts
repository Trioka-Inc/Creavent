import type pg from "pg"

// Cancels consumer@'s open orders that include Lola's Ukay, so a test can run again. A booth order is
// part of a market order, which holds the payment (docs/event-shop/05-multi-booth-basket.md §3), so the
// whole market order is canceled with its booth orders and its payment.
export async function cancelOpenOrders(db: pg.Client) {
  const { rows } = await db.query<{ id: string }>(
    `UPDATE market_orders SET status = 'canceled', canceled_by = 'consumer', canceled_at = now()
     WHERE status IN ('waiting', 'awaiting_payment') AND consumer_user_id = (SELECT id FROM users WHERE email = 'consumer@creavent.test')
       AND id IN (SELECT market_order_id FROM orders WHERE vendor_profile_id = (SELECT id FROM vendor_profiles WHERE slug = 'lolas-ukay'))
     RETURNING id`
  )
  await db.query(
    `UPDATE orders SET status = 'canceled', canceled_by = 'consumer', canceled_at = now()
     WHERE status IN ('placed', 'accepted') AND market_order_id = ANY($1::uuid[])`,
    [rows.map((r) => r.id)]
  )
  await db.query(
    `UPDATE order_payments SET status = 'expired', expired_at = now()
     WHERE status IN ('pending', 'failed') AND market_order_id IN (SELECT id FROM market_orders WHERE status = 'canceled')`
  )
  // Checkouts of earlier runs lived in that run's fake Maya: none is left open for the worker to end.
  await db.query(`UPDATE order_payments SET provider_status = 'PAYMENT_CANCELLED' WHERE status = 'expired' AND provider_checkout_id IS NOT NULL`)
}
