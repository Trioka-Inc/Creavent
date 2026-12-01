-- Slot price privacy (docs/prototype/01-data-and-api.md §2.3, F1).

-- CreateEnum
CREATE TYPE "slot_price_visibility" AS ENUM ('all_vendors', 'approved_vendors');

-- AlterTable
-- Existing events keep today's behaviour; new ones default to approved_vendors (CR-11).
ALTER TABLE "events" ADD COLUMN "slot_price_visibility" "slot_price_visibility" NOT NULL DEFAULT 'all_vendors';
ALTER TABLE "events" ALTER COLUMN "slot_price_visibility" SET DEFAULT 'approved_vendors';
