import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PgBoss } from 'pg-boss';
import { databasePoolMax } from '../config.js';

export const SEND_EMAIL_QUEUE = 'send-email';
// Hourly: announced events that have ended become completed (architecture §6.1).
export const COMPLETE_EVENTS_QUEUE = 'complete-events';
// Daily: payment records and documents past retention (spec §6.7).
export const RETENTION_QUEUE = 'retention';
// Daily: removed files and uploads that never completed (spec §11.7).
export const CLEANUP_FILES_QUEUE = 'cleanup-files';
// Nightly: pg_dump to the backups bucket (architecture §9.3).
export const BACKUP_QUEUE = 'backup-database';
// Every minute: orders nobody answered by accept_by, open Maya checkouts, and
// orders not paid by pay_by (docs/prototype/01-data-and-api.md §6).
export const EXPIRE_ORDERS_QUEUE = 'expire-orders';
// Books one automated delivery, sent in the payment's transaction (03-payments-and-delivery.md §3.4).
export const BOOK_DELIVERY_QUEUE = 'book-delivery';
// Every minute: asks the courier where its booked deliveries are (03 §3.4).
export const REFRESH_DELIVERIES_QUEUE = 'refresh-deliveries';

// pg-boss keeps its jobs in Postgres (docs/architecture.md §6.1). It starts on
// first use, so the API can boot without a database.
@Injectable()
export class BossService implements OnModuleDestroy {
  private started?: Promise<PgBoss>;

  constructor(
    private readonly connectionString = process.env.DATABASE_URL,
  ) {}

  // A failed start isn't kept: the next call tries again (the database may be back).
  get(): Promise<PgBoss> {
    this.started ??= this.start().catch((error: unknown) => {
      this.started = undefined;
      throw error;
    });
    return this.started;
  }

  private async start() {
    const boss = new PgBoss({ connectionString: this.connectionString, max: databasePoolMax().boss });
    boss.on('error', (error) => console.error('pg-boss', error));
    try {
      await boss.start();
      await boss.createQueue(SEND_EMAIL_QUEUE, {
        retryLimit: 5,
        retryDelay: 30,
        retryBackoff: true,
      });
      await boss.createQueue(COMPLETE_EVENTS_QUEUE);
      await boss.createQueue(RETENTION_QUEUE);
      await boss.createQueue(CLEANUP_FILES_QUEUE);
      await boss.createQueue(BACKUP_QUEUE, { retryLimit: 2, retryDelay: 600 });
      await boss.createQueue(EXPIRE_ORDERS_QUEUE);
      // One job queued or active per delivery (singletonKey), retried with backoff; one stopped mid-call expires
      // after 2 minutes and its next run hands it to staff (03 §3.4, §3.5).
      await boss.createQueue(BOOK_DELIVERY_QUEUE, { policy: 'exclusive', retryLimit: 5, retryDelay: 20, retryBackoff: true, retryDelayMax: 300, expireInSeconds: 120 });
      await boss.createQueue(REFRESH_DELIVERIES_QUEUE);
    } catch (error) {
      await boss.stop({ graceful: false }).catch(() => undefined);
      throw error;
    }
    return boss;
  }

  async onModuleDestroy() {
    if (this.started) await (await this.started).stop({ graceful: false });
  }
}
