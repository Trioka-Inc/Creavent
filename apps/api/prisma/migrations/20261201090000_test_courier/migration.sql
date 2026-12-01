-- B8: automatic delivery booking with a test courier (docs/prototype/01-data-and-api.md §2.13).
ALTER TYPE "delivery_provider" ADD VALUE 'test_courier';

-- The book-delivery job's attempts (03 §3.4), and when a rebook canceled the old row (03 §3.6).
ALTER TABLE "deliveries" ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "canceled_at" TIMESTAMPTZ;
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_attempts_check" CHECK ("attempts" >= 0);
