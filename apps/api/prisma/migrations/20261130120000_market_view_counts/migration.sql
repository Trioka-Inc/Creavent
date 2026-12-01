-- CreateTable
CREATE TABLE "market_view_counts" (
    "id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "event_id" UUID NOT NULL,
    "product_id" UUID,
    "count" INTEGER NOT NULL,

    CONSTRAINT "market_view_counts_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "market_view_counts" ADD CONSTRAINT "market_view_counts_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "market_view_counts" ADD CONSTRAINT "market_view_counts_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- One counter per market page and Manila day, and one per product, market and day
-- (docs/prototype/01-data-and-api.md §2.14). INSERT ... ON CONFLICT adds to them.
CREATE UNIQUE INDEX "market_view_counts_page_key" ON "market_view_counts" ("event_id", "day") WHERE "product_id" IS NULL;
CREATE UNIQUE INDEX "market_view_counts_product_key" ON "market_view_counts" ("event_id", "product_id", "day") WHERE "product_id" IS NOT NULL;

-- Like every table in public (20261130090000_rls_on_public_tables).
ALTER TABLE "market_view_counts" ENABLE ROW LEVEL SECURITY;
