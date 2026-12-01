-- CreateEnum
CREATE TYPE "order_payment_provider" AS ENUM ('maya');

-- CreateEnum
CREATE TYPE "order_payment_status" AS ENUM ('pending', 'paid', 'expired', 'failed', 'refunded');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "notification_type" ADD VALUE 'order_paid';
ALTER TYPE "notification_type" ADD VALUE 'order_payment_expired';
ALTER TYPE "notification_type" ADD VALUE 'staff_alert';

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "paid_at" TIMESTAMPTZ,
ADD COLUMN     "pay_by" TIMESTAMPTZ,
ADD COLUMN     "pay_extended_at" TIMESTAMPTZ,
ADD COLUMN     "payment_expired_at" TIMESTAMPTZ;

-- CreateTable
CREATE TABLE "order_payments" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "provider" "order_payment_provider" NOT NULL DEFAULT 'maya',
    "status" "order_payment_status" NOT NULL DEFAULT 'pending',
    "amount" DECIMAL(10,2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'PHP',
    "provider_reference" TEXT,
    "provider_checkout_id" TEXT,
    "checkout_url" TEXT,
    "provider_status" TEXT,
    "method" TEXT,
    "checked_at" TIMESTAMPTZ,
    "paid_at" TIMESTAMPTZ,
    "failed_at" TIMESTAMPTZ,
    "expired_at" TIMESTAMPTZ,
    "refunded_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "order_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_webhook_events" (
    "id" UUID NOT NULL,
    "provider" "order_payment_provider" NOT NULL DEFAULT 'maya',
    "provider_event_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "received_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ,

    CONSTRAINT "payment_webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "order_payments_order_id_key" ON "order_payments"("order_id");

-- CreateIndex
CREATE INDEX "order_payments_status_created_at_idx" ON "order_payments"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "payment_webhook_events_provider_event_id_key" ON "payment_webhook_events"("provider_event_id");

-- AddForeignKey
ALTER TABLE "order_payments" ADD CONSTRAINT "order_payments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Orders accepted before payments existed (local B4 runs): a pay_by from
-- their acceptance and their payment record, so the expiry job ends them.
UPDATE "orders" SET "pay_by" = "accepted_at" + interval '10 minutes' WHERE "accepted_at" IS NOT NULL;
INSERT INTO "order_payments" ("id", "order_id", "amount", "currency", "updated_at")
SELECT gen_random_uuid(), "id", "total", "currency", now() FROM "orders" WHERE "status" = 'accepted';

-- Rules the database keeps (docs/prototype/01-data-and-api.md §2.7, §2.9).
-- pay_by exists from acceptance on, and so does the extension.
ALTER TABLE "orders" ADD CONSTRAINT "orders_pay_by_check" CHECK (("accepted_at" IS NULL) = ("pay_by" IS NULL));
ALTER TABLE "orders" ADD CONSTRAINT "orders_pay_extended_check" CHECK ("pay_extended_at" IS NULL OR "accepted_at" IS NOT NULL);
-- For the pay_by part of the expire-orders job.
CREATE INDEX "orders_pay_by_idx" ON "orders" ("pay_by") WHERE "status" = 'accepted';

ALTER TABLE "order_payments" ADD CONSTRAINT "order_payments_amount_check" CHECK ("amount" > 0);
-- Webhooks and checks find the row by the current checkout; each attempt's reference is unique.
CREATE UNIQUE INDEX "order_payments_checkout_key" ON "order_payments" ("provider", "provider_checkout_id") WHERE "provider_checkout_id" IS NOT NULL;
CREATE UNIQUE INDEX "order_payments_reference_key" ON "order_payments" ("provider_reference") WHERE "provider_reference" IS NOT NULL;
