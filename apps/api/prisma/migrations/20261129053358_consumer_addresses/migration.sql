-- CreateEnum
CREATE TYPE "address_pin_source" AS ENUM ('gps', 'search', 'drag');

-- AlterTable
ALTER TABLE "events" ADD COLUMN     "barangay" TEXT,
ADD COLUMN     "barangay_psgc_code" TEXT,
ADD COLUMN     "landmark" TEXT,
ADD COLUMN     "plus_code" TEXT;

-- CreateTable
CREATE TABLE "delivery_addresses" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "label" TEXT,
    "recipient_name" TEXT,
    "phone" TEXT,
    "address_line" TEXT,
    "landmark" TEXT,
    "barangay" TEXT,
    "barangay_psgc_code" TEXT,
    "city" TEXT,
    "latitude" DECIMAL(9,6),
    "longitude" DECIMAL(9,6),
    "plus_code" TEXT,
    "pin_source" "address_pin_source" NOT NULL,
    "gps_accuracy_m" INTEGER,
    "pin_confirmed_at" TIMESTAMPTZ NOT NULL,
    "google_place_id" TEXT,
    "notes" TEXT,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "delivery_addresses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "delivery_addresses_user_id_idx" ON "delivery_addresses"("user_id");

-- AddForeignKey
ALTER TABLE "delivery_addresses" ADD CONSTRAINT "delivery_addresses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Rules Prisma can't express (docs/prototype/01-data-and-api.md §2.6).
ALTER TABLE "delivery_addresses" ADD CONSTRAINT "delivery_addresses_coordinates_check"
  CHECK ("latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180);
-- At most one default per user, among addresses not deleted.
CREATE UNIQUE INDEX "delivery_addresses_one_default_key" ON "delivery_addresses" ("user_id") WHERE "is_default" AND "deleted_at" IS NULL;
-- A GPS accuracy only for a GPS pin.
ALTER TABLE "delivery_addresses" ADD CONSTRAINT "delivery_addresses_gps_accuracy_check"
  CHECK ("gps_accuracy_m" IS NULL OR ("pin_source" = 'gps' AND "gps_accuracy_m" >= 0));
-- A live address has every field an order needs. A deleted one keeps none of
-- the personal ones and isn't the default (00-overview.md §4, retention).
ALTER TABLE "delivery_addresses" ADD CONSTRAINT "delivery_addresses_personal_fields_check" CHECK (
  CASE WHEN "deleted_at" IS NULL
    THEN num_nonnulls("recipient_name", "phone", "address_line", "landmark", "barangay", "barangay_psgc_code", "city", "latitude", "longitude", "plus_code") = 10
    ELSE num_nonnulls("label", "recipient_name", "phone", "address_line", "landmark", "barangay", "barangay_psgc_code", "city", "latitude", "longitude", "plus_code", "gps_accuracy_m", "google_place_id", "notes") = 0
      AND NOT "is_default"
  END
);
