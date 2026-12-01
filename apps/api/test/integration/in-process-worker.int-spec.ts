import type { INestApplication } from '@nestjs/common';
import { manilaInstant, manilaParts } from '@creavent/shared';
import type { App } from 'supertest/types.js';
import { inject } from 'vitest';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { catchUp } from '../../src/jobs/workers.js';
import { BossService, EXPIRE_ORDERS_QUEUE, SEND_EMAIL_QUEUE } from '../../src/notifications/boss.service.js';
import { OutboxService } from '../../src/notifications/outbox.service.js';
import { createTestApp } from './app.js';
import { createTestPrisma, resetDatabase } from './db.js';
import { readyEvent } from './events.js';
import { createOrganizer, createUser } from './factories.js';
import { MemoryStorage } from './memory-storage.js';
import { createConsumer, createLiveMarket, createOrder } from './orders.js';

const HOUR = 3_600_000;

// Yesterday in Manila, so the event keeps the schedule check (it ends later in the day than it starts) at any hour.
function endedYesterday() {
  const day = manilaParts(new Date(Date.now() - 24 * HOUR)).date;
  return { startsAt: manilaInstant(day, '10:00'), endsAt: manilaInstant(day, '18:00') };
}

async function until(check: () => Promise<boolean>, ms = 15_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('timed out');
}

// Render's free plan has no background workers and sleeps after 15 idle
// minutes, so the API runs the jobs itself and catches up when it wakes
// (docs/deploy-free.md).
describe('the worker inside the API (RUN_WORKER_IN_API=true)', () => {
  let prisma: PrismaClient;
  let app: INestApplication<App> | undefined;

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    const boss = new BossService(inject('databaseUrl'));
    await (await boss.get()).deleteAllJobs(SEND_EMAIL_QUEUE);
    await boss.onModuleDestroy();
    vi.stubEnv('EMAIL_DRIVER', 'log');
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const queueEmail = (outbox: OutboxService, userId: string) =>
    prisma.$transaction((tx) =>
      outbox.queue(tx, {
        userId,
        toEmail: 'maria@example.com',
        type: 'email_verification',
        payload: { name: 'Maria', url: 'http://localhost:3100/verify?token=abc', supportEmail: 'support@creavent.example' },
      }),
    );

  it('sends a queued outbox email from the API process', async () => {
    vi.stubEnv('RUN_WORKER_IN_API', 'true');
    app = await createTestApp();
    const user = await createUser(prisma);

    const email = await queueEmail(app.get(OutboxService), user.id);

    await until(async () => (await prisma.emailNotification.findUniqueOrThrow({ where: { id: email.id } })).status === 'sent');
  });

  it('leaves an email the email route refused for pg-boss to retry (EMAIL_DRIVER=vercel)', async () => {
    vi.stubEnv('RUN_WORKER_IN_API', 'true');
    vi.stubEnv('EMAIL_DRIVER', 'vercel');
    vi.stubEnv('EMAIL_ROUTE_SECRET', 's3cret');
    const fetch = vi.fn().mockResolvedValue(Response.json({ message: 'Invalid login' }, { status: 502 }));
    vi.stubGlobal('fetch', fetch);
    app = await createTestApp();
    const boss = await app.get(BossService).get();
    const user = await createUser(prisma);

    const email = await queueEmail(app.get(OutboxService), user.id);

    await until(async () => (await boss.findJobs(SEND_EMAIL_QUEUE, { data: { emailId: email.id } }))[0]?.state === 'retry');
    expect(await prisma.emailNotification.findUniqueOrThrow({ where: { id: email.id } })).toMatchObject({ status: 'failed', error: 'The email route answered 502: Invalid login' });
    expect(fetch).toHaveBeenCalledWith('http://localhost:3100/internal/email', expect.objectContaining({ method: 'POST' }));
  });

  it('expires an unanswered order from the API process, on boot and every minute', async () => {
    const market = await createLiveMarket(prisma);
    const { user } = await createConsumer(prisma);
    const order = await createOrder(prisma, market, user.id, { acceptBy: new Date(Date.now() - 60_000) });
    vi.stubEnv('RUN_WORKER_IN_API', 'true');

    app = await createTestApp();

    await until(async () => (await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status === 'expired');
    const boss = await app.get(BossService).get();
    await until(async () => (await boss.getSchedules()).some((s) => s.name === EXPIRE_ORDERS_QUEUE && s.cron === '* * * * *'));
  });

  it('starts no workers without the flag', async () => {
    const organizer = await createOrganizer(prisma);
    const ended = await readyEvent(prisma, organizer.profile.id, { status: 'announced', ...endedYesterday() });

    app = await createTestApp();

    expect((await prisma.event.findUniqueOrThrow({ where: { id: ended } })).status).toBe('announced');
  });

  it('on boot, completes an event that ended while it slept and sends an email whose job is gone', async () => {
    const organizer = await createOrganizer(prisma);
    const ended = await readyEvent(prisma, organizer.profile.id, { status: 'announced', ...endedYesterday() });
    // Failed after its last retry, with no job left to send it.
    const stuck = await prisma.emailNotification.create({
      data: { toEmail: 'maria@example.com', type: 'email_verification', status: 'failed', error: 'timeout', payload: { name: 'Maria', url: 'http://x', supportEmail: 'support@creavent.example' } },
    });
    // Older than a day: its link has expired, so it stays failed.
    const old = await prisma.emailNotification.create({
      data: { toEmail: 'old@example.com', type: 'email_verification', status: 'failed', createdAt: new Date(Date.now() - 25 * HOUR), payload: { name: 'Old', url: 'http://x', supportEmail: 'support@creavent.example' } },
    });
    vi.stubEnv('RUN_WORKER_IN_API', 'true');

    app = await createTestApp();

    // The catch-up runs after the API is up, so a waking request never waits for it.
    await until(async () => (await prisma.event.findUniqueOrThrow({ where: { id: ended } })).status === 'completed');
    await until(async () => (await prisma.emailNotification.findUniqueOrThrow({ where: { id: stuck.id } })).status === 'sent');
    expect((await prisma.emailNotification.findUniqueOrThrow({ where: { id: old.id } })).status).toBe('failed');
  });

  it('changes nothing when the catch-up runs twice', async () => {
    const organizer = await createOrganizer(prisma);
    const ended = await readyEvent(prisma, organizer.profile.id, { status: 'announced', ...endedYesterday() });
    await prisma.emailNotification.create({
      data: { toEmail: 'maria@example.com', type: 'email_verification', status: 'queued', payload: { name: 'Maria', url: 'http://x', supportEmail: 'support@creavent.example' } },
    });
    const boss = new BossService(inject('databaseUrl'));
    const deps = { prisma, boss: await boss.get(), storage: new MemoryStorage(), outbox: new OutboxService(boss) };
    const state = async () => ({
      event: await prisma.event.findUniqueOrThrow({ where: { id: ended }, select: { status: true, completedAt: true } }),
      jobs: (await deps.boss.findJobs(SEND_EMAIL_QUEUE)).length,
    });

    await catchUp(deps);
    const once = await state();
    await catchUp(deps);

    expect(once).toMatchObject({ event: { status: 'completed' }, jobs: 1 });
    expect(await state()).toEqual(once);
    await boss.onModuleDestroy();
  });

  it('never queues again an email whose send job used up its retries', async () => {
    const email = await prisma.emailNotification.create({
      data: { toEmail: 'bounce@example.com', type: 'email_verification', status: 'failed', error: 'rejected', payload: { name: 'B', url: 'http://x', supportEmail: 'support@creavent.example' } },
    });
    const boss = new BossService(inject('databaseUrl'));
    const pg = await boss.get();
    await pg.send(SEND_EMAIL_QUEUE, { emailId: email.id }, { retryLimit: 0 });
    const [job] = await pg.fetch(SEND_EMAIL_QUEUE);
    await pg.fail(SEND_EMAIL_QUEUE, job!.id);

    await catchUp({ prisma, boss: pg, storage: new MemoryStorage(), outbox: new OutboxService(boss) });

    expect((await pg.findJobs(SEND_EMAIL_QUEUE)).map((j) => j.state)).toEqual(['failed']);
    await boss.onModuleDestroy();
  });
});
