-- CreateEnum
CREATE TYPE "delivery_provider" AS ENUM ('staff_maxim', 'grabexpress', 'maxim_business');

-- CreateEnum
CREATE TYPE "delivery_status" AS ENUM ('pending', 'booking', 'booked', 'rider_assigned', 'picked_up', 'delivered', 'needs_staff', 'canceled', 'failed');

-- CreateEnum
CREATE TYPE "delivery_event_kind" AS ENUM ('webhook', 'job', 'staff_action', 'staff_note');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "notification_type" ADD VALUE 'delivery_rider_assigned';
ALTER TYPE "notification_type" ADD VALUE 'delivery_picked_up';
ALTER TYPE "notification_type" ADD VALUE 'order_completed';
ALTER TYPE "notification_type" ADD VALUE 'order_failed';

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "completed_at" TIMESTAMPTZ,
ADD COLUMN     "fail_reason" TEXT,
ADD COLUMN     "failed_at" TIMESTAMPTZ;

-- CreateTable
CREATE TABLE "deliveries" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "provider" "delivery_provider" NOT NULL,
    "status" "delivery_status" NOT NULL DEFAULT 'pending',
    "external_ref" TEXT,
    "quote_amount" DECIMAL(10,2),
    "fare_amount" DECIMAL(10,2),
    "rider_name" TEXT,
    "rider_phone" TEXT,
    "vehicle_plate" TEXT,
    "last_error" TEXT,
    "booked_at" TIMESTAMPTZ,
    "rider_assigned_at" TIMESTAMPTZ,
    "picked_up_at" TIMESTAMPTZ,
    "delivered_at" TIMESTAMPTZ,
    "failed_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery_events" (
    "id" UUID NOT NULL,
    "delivery_id" UUID NOT NULL,
    "kind" "delivery_event_kind" NOT NULL,
    "from_status" "delivery_status",
    "to_status" "delivery_status",
    "actor_user_id" UUID,
    "payload" JSONB,
    "note" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),

    CONSTRAINT "delivery_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "deliveries_order_id_idx" ON "deliveries"("order_id");

-- CreateIndex
CREATE INDEX "deliveries_status_updated_at_idx" ON "deliveries"("status", "updated_at");

-- CreateIndex
CREATE INDEX "delivery_events_delivery_id_created_at_idx" ON "delivery_events"("delivery_id", "created_at");

-- AddForeignKey
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_events" ADD CONSTRAINT "delivery_events_delivery_id_fkey" FOREIGN KEY ("delivery_id") REFERENCES "deliveries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_events" ADD CONSTRAINT "delivery_events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Rules the database keeps (docs/prototype/01-data-and-api.md §2.7, §2.10).
-- A reason exactly when staff closed the order as failed.
ALTER TABLE "orders" ADD CONSTRAINT "orders_fail_check" CHECK (("status" = 'failed') = ("fail_reason" IS NOT NULL));
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_amounts_check" CHECK (("quote_amount" IS NULL OR "quote_amount" >= 0) AND ("fare_amount" IS NULL OR "fare_amount" >= 0));
-- At most one active delivery per order (00 §4).
CREATE UNIQUE INDEX "deliveries_one_active_per_order_key" ON "deliveries" ("order_id") WHERE "status" NOT IN ('delivered', 'canceled', 'failed');
-- One booking per provider reference: a Maxim reference pasted on a second delivery is a mistake.
CREATE UNIQUE INDEX "deliveries_external_ref_key" ON "deliveries" ("provider", "external_ref") WHERE "external_ref" IS NOT NULL;

-- Orders paid before deliveries existed (local B5 runs) wait for staff to book them, as a new payment does.
INSERT INTO "deliveries" ("id", "order_id", "provider", "status", "quote_amount", "updated_at")
SELECT gen_random_uuid(), "id", 'staff_maxim', 'needs_staff', "delivery_fee", now() FROM "orders" WHERE "status" = 'paid';
INSERT INTO "delivery_events" ("id", "delivery_id", "kind", "from_status", "to_status", "note")
SELECT gen_random_uuid(), "id", 'job', NULL, 'pending', 'Created on payment' FROM "deliveries";
INSERT INTO "delivery_events" ("id", "delivery_id", "kind", "from_status", "to_status")
SELECT gen_random_uuid(), "id", 'job', 'pending', 'needs_staff' FROM "deliveries";
