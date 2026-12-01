-- CreateEnum
CREATE TYPE "order_status" AS ENUM ('placed', 'accepted', 'declined', 'expired', 'canceled', 'paid', 'payment_expired', 'completed', 'failed');

-- CreateEnum
CREATE TYPE "order_decline_reason" AS ENUM ('out_of_stock', 'sold_at_booth', 'closing_soon', 'cannot_hand_over', 'other');

-- CreateEnum
CREATE TYPE "order_canceled_by" AS ENUM ('consumer', 'vendor', 'staff', 'system');

-- CreateEnum
CREATE TYPE "delivery_fee_basis" AS ENUM ('formula', 'courier_quote');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "notification_type" ADD VALUE 'order_placed';
ALTER TYPE "notification_type" ADD VALUE 'order_accepted';
ALTER TYPE "notification_type" ADD VALUE 'order_declined';
ALTER TYPE "notification_type" ADD VALUE 'order_expired';
ALTER TYPE "notification_type" ADD VALUE 'order_canceled';

-- AlterTable
ALTER TABLE "events" ADD COLUMN     "ordering_enabled" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "vendor_profiles" ADD COLUMN     "orders_enabled_at" TIMESTAMPTZ;

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "event_id" UUID NOT NULL,
    "slot_assignment_id" UUID NOT NULL,
    "vendor_profile_id" UUID NOT NULL,
    "consumer_user_id" UUID NOT NULL,
    "status" "order_status" NOT NULL DEFAULT 'placed',
    "subtotal" DECIMAL(10,2) NOT NULL,
    "delivery_fee" DECIMAL(10,2) NOT NULL,
    "delivery_distance_km" DECIMAL(6,2) NOT NULL,
    "delivery_fee_basis" "delivery_fee_basis" NOT NULL,
    "commission_rate" DECIMAL(5,4) NOT NULL,
    "commission_amount" DECIMAL(10,2) NOT NULL,
    "total" DECIMAL(10,2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'PHP',
    "pickup_snapshot" JSONB,
    "dropoff_snapshot" JSONB,
    "decline_reason" "order_decline_reason",
    "decline_note" TEXT,
    "cancel_reason" TEXT,
    "canceled_by" "order_canceled_by",
    "courier_consent_at" TIMESTAMPTZ NOT NULL,
    "accept_by" TIMESTAMPTZ NOT NULL,
    "placed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "accepted_at" TIMESTAMPTZ,
    "declined_at" TIMESTAMPTZ,
    "expired_at" TIMESTAMPTZ,
    "canceled_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_items" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "name_snapshot" TEXT NOT NULL,
    "unit_price" DECIMAL(10,2) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "line_total" DECIMAL(10,2) NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "orders_number_key" ON "orders"("number");

-- CreateIndex
CREATE INDEX "orders_vendor_profile_id_status_placed_at_idx" ON "orders"("vendor_profile_id", "status", "placed_at");

-- CreateIndex
CREATE INDEX "orders_consumer_user_id_placed_at_idx" ON "orders"("consumer_user_id", "placed_at");

-- CreateIndex
CREATE INDEX "orders_event_id_status_idx" ON "orders"("event_id", "status");

-- CreateIndex
CREATE INDEX "order_items_product_id_idx" ON "order_items"("product_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_items_order_id_product_id_key" ON "order_items"("order_id", "product_id");

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_slot_assignment_id_fkey" FOREIGN KEY ("slot_assignment_id") REFERENCES "slot_assignments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_vendor_profile_id_fkey" FOREIGN KEY ("vendor_profile_id") REFERENCES "vendor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_consumer_user_id_fkey" FOREIGN KEY ("consumer_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Rules the database keeps (docs/prototype/01-data-and-api.md §2.7, §2.8).
-- Paying (B5) and delivery (B6) add the pay_by and fail checks with their columns.
ALTER TABLE "orders" ADD CONSTRAINT "orders_money_check" CHECK (
  "subtotal" > 0 AND "delivery_fee" >= 0 AND "delivery_distance_km" >= 0
  AND "commission_rate" >= 0 AND "commission_rate" < 1
  AND "commission_amount" >= 0 AND "commission_amount" <= "subtotal"
  AND "total" = "subtotal" + "delivery_fee"
);
-- A reason exactly when declined, and a note when the reason is "other".
ALTER TABLE "orders" ADD CONSTRAINT "orders_decline_check" CHECK (
  ("status" = 'declined') = ("decline_reason" IS NOT NULL)
  AND ("decline_reason" IS DISTINCT FROM 'other' OR "decline_note" IS NOT NULL)
);
-- Who canceled, exactly when canceled.
ALTER TABLE "orders" ADD CONSTRAINT "orders_canceled_by_check" CHECK (("status" = 'canceled') = ("canceled_by" IS NOT NULL));
-- One waiting order per consumer per booth: stops double taps on Place order.
CREATE UNIQUE INDEX "orders_one_placed_per_booth_key" ON "orders" ("consumer_user_id", "slot_assignment_id") WHERE "status" = 'placed';
-- For the expire-orders job.
CREATE INDEX "orders_accept_by_idx" ON "orders" ("accept_by") WHERE "status" = 'placed';

ALTER TABLE "order_items" ADD CONSTRAINT "order_items_amounts_check" CHECK (
  "unit_price" > 0 AND "quantity" BETWEEN 1 AND 20 AND "line_total" = "unit_price" * "quantity"
);
