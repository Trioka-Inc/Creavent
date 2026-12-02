-- Multi-booth basket (docs/event-shop/05-multi-booth-basket.md §4.7): a market
-- order holds what a basket's booths share (the address, the delivery fee, the
-- payment window, the payment and the delivery); each booth keeps its order.

-- CreateEnum
CREATE TYPE "market_order_status" AS ENUM ('waiting', 'awaiting_payment', 'paid', 'completed', 'failed', 'unfulfilled', 'canceled', 'payment_expired');
CREATE TYPE "order_refund_kind" AS ENUM ('booth_failed', 'delivery_failed', 'late_payment');
CREATE TYPE "order_refund_status" AS ENUM ('due', 'refunded');

-- The shopper's emails when payment opens, or when no booth accepted (05 §8.2).
ALTER TYPE "notification_type" ADD VALUE 'market_order_payable';
ALTER TYPE "notification_type" ADD VALUE 'market_order_unfulfilled';

-- CreateTable
CREATE TABLE "market_orders" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "event_id" UUID NOT NULL,
    "consumer_user_id" UUID NOT NULL,
    "status" "market_order_status" NOT NULL DEFAULT 'waiting',
    "delivery_fee" DECIMAL(10,2) NOT NULL,
    "delivery_distance_km" DECIMAL(6,2) NOT NULL,
    "delivery_fee_basis" "delivery_fee_basis" NOT NULL,
    "dropoff_snapshot" JSONB,
    "courier_consent_at" TIMESTAMPTZ NOT NULL,
    "accept_by" TIMESTAMPTZ NOT NULL,
    "payment_opened_at" TIMESTAMPTZ,
    "pay_by" TIMESTAMPTZ,
    "pay_extended_at" TIMESTAMPTZ,
    "canceled_by" "order_canceled_by",
    "cancel_reason" TEXT,
    "fail_reason" TEXT,
    "currency" CHAR(3) NOT NULL DEFAULT 'PHP',
    "placed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paid_at" TIMESTAMPTZ,
    "completed_at" TIMESTAMPTZ,
    "failed_at" TIMESTAMPTZ,
    "unfulfilled_at" TIMESTAMPTZ,
    "canceled_at" TIMESTAMPTZ,
    "payment_expired_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "market_orders_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "order_refunds" (
    "id" UUID NOT NULL,
    "order_payment_id" UUID NOT NULL,
    "order_id" UUID,
    "kind" "order_refund_kind" NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "status" "order_refund_status" NOT NULL DEFAULT 'due',
    "reason" TEXT NOT NULL,
    "refunded_by_user_id" UUID,
    "refunded_at" TIMESTAMPTZ,
    "note" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "order_refunds_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "market_orders_number_key" ON "market_orders"("number");
CREATE INDEX "market_orders_consumer_user_id_placed_at_idx" ON "market_orders"("consumer_user_id", "placed_at");
CREATE INDEX "market_orders_event_id_status_idx" ON "market_orders"("event_id", "status");
ALTER TABLE "market_orders" ADD CONSTRAINT "market_orders_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "market_orders" ADD CONSTRAINT "market_orders_consumer_user_id_fkey" FOREIGN KEY ("consumer_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill: one market order per existing order, which becomes its only booth order.
ALTER TABLE "orders" ADD COLUMN "market_order_id" UUID;
UPDATE "orders" SET "market_order_id" = gen_random_uuid();
INSERT INTO "market_orders" (
    "id", "event_id", "consumer_user_id", "status", "delivery_fee", "delivery_distance_km", "delivery_fee_basis",
    "dropoff_snapshot", "courier_consent_at", "accept_by", "payment_opened_at", "pay_by", "pay_extended_at",
    "canceled_by", "cancel_reason", "fail_reason", "currency", "placed_at", "paid_at", "completed_at", "failed_at",
    "unfulfilled_at", "canceled_at", "payment_expired_at", "created_at", "updated_at"
)
SELECT
    o."market_order_id", o."event_id", o."consumer_user_id",
    (CASE o."status"
        WHEN 'placed' THEN 'waiting'
        WHEN 'accepted' THEN 'awaiting_payment'
        WHEN 'declined' THEN 'unfulfilled'
        WHEN 'expired' THEN 'unfulfilled'
        ELSE o."status"::text
    END)::"market_order_status",
    o."delivery_fee", o."delivery_distance_km", o."delivery_fee_basis", o."dropoff_snapshot", o."courier_consent_at",
    o."accept_by", o."accepted_at", o."pay_by", o."pay_extended_at",
    o."canceled_by", o."cancel_reason", o."fail_reason", o."currency", o."placed_at", o."paid_at", o."completed_at", o."failed_at",
    coalesce(o."declined_at", o."expired_at"), o."canceled_at", o."payment_expired_at", o."created_at", o."updated_at"
FROM "orders" o;
-- Numbers follow placement order, then the sequence carries on after them.
UPDATE "market_orders" m SET "number" = n.rn FROM (SELECT "id", row_number() OVER (ORDER BY "placed_at", "id") AS rn FROM "market_orders") n WHERE n."id" = m."id";
SELECT setval(pg_get_serial_sequence('market_orders', 'number'), greatest((SELECT max("number") FROM "market_orders"), 1), (SELECT count(*) > 0 FROM "market_orders"));
ALTER TABLE "orders" ALTER COLUMN "market_order_id" SET NOT NULL;
ALTER TABLE "orders" ADD CONSTRAINT "orders_market_order_id_fkey" FOREIGN KEY ("market_order_id") REFERENCES "market_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "orders_market_order_id_slot_assignment_id_key" ON "orders"("market_order_id", "slot_assignment_id");

-- Payments move to the market order.
ALTER TABLE "order_payments" ADD COLUMN "market_order_id" UUID;
UPDATE "order_payments" p SET "market_order_id" = o."market_order_id" FROM "orders" o WHERE o."id" = p."order_id";
ALTER TABLE "order_payments" ALTER COLUMN "market_order_id" SET NOT NULL;
ALTER TABLE "order_payments" DROP CONSTRAINT "order_payments_order_id_fkey";
DROP INDEX "order_payments_order_id_key";
ALTER TABLE "order_payments" DROP COLUMN "order_id";
CREATE UNIQUE INDEX "order_payments_market_order_id_key" ON "order_payments"("market_order_id");
ALTER TABLE "order_payments" ADD CONSTRAINT "order_payments_market_order_id_fkey" FOREIGN KEY ("market_order_id") REFERENCES "market_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Deliveries move to the market order.
ALTER TABLE "deliveries" ADD COLUMN "market_order_id" UUID;
UPDATE "deliveries" d SET "market_order_id" = o."market_order_id" FROM "orders" o WHERE o."id" = d."order_id";
ALTER TABLE "deliveries" ALTER COLUMN "market_order_id" SET NOT NULL;
ALTER TABLE "deliveries" DROP CONSTRAINT "deliveries_order_id_fkey";
DROP INDEX "deliveries_one_active_per_order_key";
DROP INDEX "deliveries_order_id_idx";
ALTER TABLE "deliveries" DROP COLUMN "order_id";
CREATE INDEX "deliveries_market_order_id_idx" ON "deliveries"("market_order_id");
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_market_order_id_fkey" FOREIGN KEY ("market_order_id") REFERENCES "market_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- At most one active delivery per market order (00 §4).
CREATE UNIQUE INDEX "deliveries_one_active_per_market_order_key" ON "deliveries" ("market_order_id") WHERE "status" NOT IN ('delivered', 'canceled', 'failed');

-- Refunds: what staff had to find by hand before becomes a row.
INSERT INTO "order_refunds" ("id", "order_payment_id", "kind", "amount", "status", "reason", "refunded_at", "created_at", "updated_at")
SELECT gen_random_uuid(), p."id",
    (CASE WHEN m."status" = 'failed' THEN 'delivery_failed' ELSE 'late_payment' END)::"order_refund_kind",
    p."amount",
    (CASE WHEN p."status" = 'refunded' THEN 'refunded' ELSE 'due' END)::"order_refund_status",
    (CASE WHEN m."status" = 'failed' THEN 'The delivery failed' ELSE 'Paid after the order ended' END),
    p."refunded_at", coalesce(p."refunded_at", p."paid_at", p."updated_at"), p."updated_at"
FROM "order_payments" p JOIN "market_orders" m ON m."id" = p."market_order_id"
WHERE p."status" = 'refunded' OR (p."status" = 'paid' AND m."status" IN ('failed', 'canceled', 'payment_expired'));

ALTER TABLE "order_refunds" ADD CONSTRAINT "order_refunds_order_payment_id_fkey" FOREIGN KEY ("order_payment_id") REFERENCES "order_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "order_refunds" ADD CONSTRAINT "order_refunds_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "order_refunds" ADD CONSTRAINT "order_refunds_refunded_by_user_id_fkey" FOREIGN KEY ("refunded_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "order_refunds_order_payment_id_idx" ON "order_refunds"("order_payment_id");
-- One refund per failed booth order.
CREATE UNIQUE INDEX "order_refunds_order_id_key" ON "order_refunds"("order_id");
ALTER TABLE "order_refunds" ADD CONSTRAINT "order_refunds_amount_check" CHECK ("amount" > 0);
ALTER TABLE "order_refunds" ADD CONSTRAINT "order_refunds_done_check" CHECK (("status" = 'refunded') = ("refunded_at" IS NOT NULL));
CREATE INDEX "order_refunds_due_idx" ON "order_refunds" ("created_at") WHERE "status" = 'due';

-- The moved columns leave orders, with their checks.
ALTER TABLE "orders" DROP CONSTRAINT "orders_money_check";
ALTER TABLE "orders" DROP CONSTRAINT "orders_pay_by_check";
ALTER TABLE "orders" DROP CONSTRAINT "orders_pay_extended_check";
DROP INDEX "orders_pay_by_idx";
ALTER TABLE "orders" DROP COLUMN "delivery_fee", DROP COLUMN "delivery_distance_km", DROP COLUMN "delivery_fee_basis",
    DROP COLUMN "total", DROP COLUMN "dropoff_snapshot", DROP COLUMN "courier_consent_at", DROP COLUMN "pay_by", DROP COLUMN "pay_extended_at";
ALTER TABLE "orders" ADD CONSTRAINT "orders_money_check" CHECK (
  "subtotal" > 0 AND "commission_rate" >= 0 AND "commission_rate" < 1
  AND "commission_amount" >= 0 AND "commission_amount" <= "subtotal"
);

-- Checks on the market order.
ALTER TABLE "market_orders" ADD CONSTRAINT "market_orders_money_check" CHECK ("delivery_fee" >= 0 AND "delivery_distance_km" >= 0);
ALTER TABLE "market_orders" ADD CONSTRAINT "market_orders_pay_by_check" CHECK (("payment_opened_at" IS NULL) = ("pay_by" IS NULL));
ALTER TABLE "market_orders" ADD CONSTRAINT "market_orders_canceled_by_check" CHECK (("status" = 'canceled') = ("canceled_by" IS NOT NULL));
-- For the expire-orders job.
CREATE INDEX "market_orders_accept_by_idx" ON "market_orders" ("accept_by") WHERE "status" = 'waiting';
CREATE INDEX "market_orders_pay_by_idx" ON "market_orders" ("pay_by") WHERE "status" = 'awaiting_payment';

-- Like every table in public (20261130090000_rls_on_public_tables).
ALTER TABLE "market_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "order_refunds" ENABLE ROW LEVEL SECURITY;
