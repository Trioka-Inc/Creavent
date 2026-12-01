import { Logger } from '@nestjs/common';
import type { PgBoss } from 'pg-boss';
import { completeEndedEvents } from '../events/complete-events.js';
import type { ObjectStorage } from '../files/storage.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { bookDelivery, refreshDeliveries } from '../deliveries/delivery-jobs.js';
import { configuredProviders, type DeliveryProvider, type DeliveryProviderName } from '../deliveries/provider.js';
import { BACKUP_QUEUE, BOOK_DELIVERY_QUEUE, CLEANUP_FILES_QUEUE, COMPLETE_EVENTS_QUEUE, EXPIRE_ORDERS_QUEUE, REFRESH_DELIVERIES_QUEUE, RETENTION_QUEUE, SEND_EMAIL_QUEUE } from '../notifications/boss.service.js';
import { deliverEmail } from '../notifications/deliver-email.js';
import { createEmailSender, type EmailSender } from '../notifications/email-sender.js';
import type { OutboxService } from '../notifications/outbox.service.js';
import { runPaymentJobs } from '../order-payments/checkout.js';
import { mayaClient, type Maya } from '../order-payments/maya-client.js';
import { expireOrders } from '../orders/expire-orders.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { PublicRefreshService } from '../public/public-refresh.service.js';
import { backupDatabase, createR2BackupStore } from './backup.js';
import { cleanUpFiles } from './cleanup.js';
import { purgeExpiredPaymentRecords } from './retention.js';

type Deps = { prisma: PrismaClient | PrismaService; boss: PgBoss; storage: ObjectStorage; outbox: OutboxService; maya?: Maya; providers?: Record<DeliveryProviderName, DeliveryProvider> };

const DAY = 24 * 3_600_000;

// The scheduled jobs, shared by their queues and the catch-up.
function scheduledJobs({ prisma, boss, storage, outbox, maya = mayaClient(), providers = configuredProviders() }: Deps) {
  const refresh = new PublicRefreshService();
  return {
    // Where the courier is with each booked delivery (03-payments-and-delivery.md §3.4).
    refreshDeliveries: async () => {
      await refreshDeliveries(prisma, { outbox, providers, boss });
    },
    // The API refuses a late answer or payment on its own, so a stopped worker
    // only delays the expiry emails (docs/event-shop/01-data-and-api.md §6). It
    // also asks Maya about open checkouts and ends unpaid orders at pay_by
    // (03-payments-and-delivery.md §2.4.6, §2.5).
    expireOrders: async () => {
      const expired = await expireOrders(prisma, outbox);
      if (expired) new Logger('ExpireOrders').log(`Expired ${expired} unanswered orders`);
      const payments = await runPaymentJobs({ prisma, outbox, maya });
      if (payments.paid || payments.expired) new Logger('ExpireOrders').log(`Payments: ${payments.paid} paid, ${payments.expired} not paid in time`);
    },
    completeEvents: async () => {
      const changed = await completeEndedEvents(prisma);
      if (changed.length) {
        new Logger('CompleteEvents').log(`Marked ${changed.length - 1} ended events completed`);
        await refresh.refresh(changed);
      }
    },
    retention: async () => {
      const purged = await purgeExpiredPaymentRecords(prisma);
      if (purged) new Logger('Retention').log(`Purged payment records of ${purged} events`);
    },
    cleanUpFiles: async () => {
      const result = await cleanUpFiles(prisma, storage);
      new Logger('CleanUpFiles').log(`Deleted ${result.deleted} removed files and ${result.abandoned} unfinished uploads, kept ${result.kept}`);
    },
  };
}

// Runs on every start, because a scheduled run is skipped while the worker is
// down (a deploy, a restart).
// Every job here is safe to run again: a second run finds nothing to do. It
// logs its errors and never throws, so it can run in the background.
export async function catchUp(deps: Deps) {
  const logger = new Logger('CatchUp');
  for (const [name, run] of Object.entries(scheduledJobs(deps))) {
    try {
      await run();
    } catch (error) {
      logger.error(`${name} failed: ${(error as Error).message}`);
    }
  }
  // Emails of the last day not sent that have no send job at all (it was
  // deleted). One whose job used up its retries is left alone, so a bad address
  // isn't tried again on every start. Older links have expired (verification lasts 24 hours).
  try {
    const waiting = await deps.prisma.emailNotification.findMany({
      where: { status: { in: ['queued', 'failed'] }, createdAt: { gt: new Date(Date.now() - DAY) } },
      select: { id: true },
    });
    let queued = 0;
    for (const { id } of waiting) {
      if ((await deps.boss.findJobs(SEND_EMAIL_QUEUE, { data: { emailId: id } })).length) continue;
      await deps.boss.send(SEND_EMAIL_QUEUE, { emailId: id });
      queued += 1;
    }
    if (queued) logger.log(`Queued ${queued} emails again`);
  } catch (error) {
    logger.error(`emails failed: ${(error as Error).message}`);
  }
}

// The worker's queues and schedules (docs/architecture.md §6.1), run by
// worker.ts in its own process.
export async function startWorkers(deps: Deps, sender: EmailSender = createEmailSender()) {
  const providers = deps.providers ?? configuredProviders();
  deps = { ...deps, providers };
  const { prisma, boss, outbox } = deps;
  const jobs = scheduledJobs(deps);

  await boss.work<{ emailId: string }>(SEND_EMAIL_QUEUE, async ([job]) => {
    await deliverEmail(prisma, sender, job.data.emailId);
  });

  await boss.schedule(COMPLETE_EVENTS_QUEUE, '0 * * * *');
  await boss.work(COMPLETE_EVENTS_QUEUE, jobs.completeEvents);

  // Every minute: placed orders past accept_by become expired, open Maya checkouts are checked, and
  // accepted orders past pay_by end (01 §6).
  await boss.schedule(EXPIRE_ORDERS_QUEUE, '* * * * *');
  await boss.work(EXPIRE_ORDERS_QUEUE, jobs.expireOrders);

  // Automated deliveries (the test courier): booked as soon as the order is paid, then followed every minute (03 §3.4).
  await boss.work<{ deliveryId: string }>(BOOK_DELIVERY_QUEUE, async ([job]) => {
    await bookDelivery(prisma, { outbox, providers }, job.data.deliveryId);
  });
  await boss.schedule(REFRESH_DELIVERIES_QUEUE, '* * * * *');
  await boss.work(REFRESH_DELIVERIES_QUEUE, jobs.refreshDeliveries);

  // Daily, at night in the Philippines (architecture §6.1).
  await boss.schedule(RETENTION_QUEUE, '0 3 * * *', null, { tz: 'Asia/Manila' });
  await boss.work(RETENTION_QUEUE, jobs.retention);
  await boss.schedule(CLEANUP_FILES_QUEUE, '30 3 * * *', null, { tz: 'Asia/Manila' });
  await boss.work(CLEANUP_FILES_QUEUE, jobs.cleanUpFiles);

  // Nightly backup, where a backups bucket is set (staging and production).
  if (process.env.R2_BACKUPS_BUCKET && process.env.DATABASE_URL) {
    const databaseUrl = process.env.DATABASE_URL;
    const backups = createR2BackupStore();
    await boss.schedule(BACKUP_QUEUE, '0 2 * * *', null, { tz: 'Asia/Manila' });
    await boss.work(BACKUP_QUEUE, async () => {
      const key = await backupDatabase(backups, { databaseUrl });
      new Logger('Backup').log(`Saved ${key}`);
    });
  } else {
    await boss.unschedule(BACKUP_QUEUE);
    new Logger('Backup').warn('R2_BACKUPS_BUCKET is not set, so the nightly backup is off');
  }

  // In the background, so the queues start without waiting for it.
  void catchUp(deps);
}
