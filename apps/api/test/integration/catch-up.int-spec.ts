import { manilaInstant, manilaParts } from '@creavent/shared';
import { inject } from 'vitest';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { catchUp } from '../../src/jobs/workers.js';
import { BossService, SEND_EMAIL_QUEUE } from '../../src/notifications/boss.service.js';
import { OutboxService } from '../../src/notifications/outbox.service.js';
import { createTestPrisma, resetDatabase } from './db.js';
import { readyEvent } from './events.js';
import { createOrganizer } from './factories.js';
import { MemoryStorage } from './memory-storage.js';

const HOUR = 3_600_000;

// Yesterday in Manila, so the event keeps the schedule check (it ends later in the day than it starts) at any hour.
function endedYesterday() {
  const day = manilaParts(new Date(Date.now() - 24 * HOUR)).date;
  return { startsAt: manilaInstant(day, '10:00'), endsAt: manilaInstant(day, '18:00') };
}

// A scheduled run is skipped while the worker is down (a deploy, a restart),
// so the worker catches up when it starts (jobs/workers.ts).
describe('the catch-up when the worker starts', () => {
  let prisma: PrismaClient;
  let boss: BossService;

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    boss = new BossService(inject('databaseUrl'));
    await (await boss.get()).deleteAllJobs(SEND_EMAIL_QUEUE);
    vi.stubEnv('EMAIL_DRIVER', 'log');
  });

  afterEach(async () => {
    await boss.onModuleDestroy();
    vi.unstubAllEnvs();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const deps = async () => ({ prisma, boss: await boss.get(), storage: new MemoryStorage(), outbox: new OutboxService(boss) });

  it('completes an event that ended while it was down and queues an email whose job is gone', async () => {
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
    const pg = await boss.get();

    await catchUp(await deps());

    expect((await prisma.event.findUniqueOrThrow({ where: { id: ended } })).status).toBe('completed');
    expect(await pg.findJobs(SEND_EMAIL_QUEUE, { data: { emailId: stuck.id } })).toHaveLength(1);
    expect(await pg.findJobs(SEND_EMAIL_QUEUE, { data: { emailId: old.id } })).toHaveLength(0);
  });

  it('changes nothing when the catch-up runs twice', async () => {
    const organizer = await createOrganizer(prisma);
    const ended = await readyEvent(prisma, organizer.profile.id, { status: 'announced', ...endedYesterday() });
    await prisma.emailNotification.create({
      data: { toEmail: 'maria@example.com', type: 'email_verification', status: 'queued', payload: { name: 'Maria', url: 'http://x', supportEmail: 'support@creavent.example' } },
    });
    const d = await deps();
    const state = async () => ({
      event: await prisma.event.findUniqueOrThrow({ where: { id: ended }, select: { status: true, completedAt: true } }),
      jobs: (await d.boss.findJobs(SEND_EMAIL_QUEUE)).length,
    });

    await catchUp(d);
    const once = await state();
    await catchUp(d);

    expect(once).toMatchObject({ event: { status: 'completed' }, jobs: 1 });
    expect(await state()).toEqual(once);
  });

  it('never queues again an email whose send job used up its retries', async () => {
    const email = await prisma.emailNotification.create({
      data: { toEmail: 'bounce@example.com', type: 'email_verification', status: 'failed', error: 'rejected', payload: { name: 'B', url: 'http://x', supportEmail: 'support@creavent.example' } },
    });
    const pg = await boss.get();
    await pg.send(SEND_EMAIL_QUEUE, { emailId: email.id }, { retryLimit: 0 });
    const [job] = await pg.fetch(SEND_EMAIL_QUEUE);
    await pg.fail(SEND_EMAIL_QUEUE, job!.id);

    await catchUp(await deps());

    expect((await pg.findJobs(SEND_EMAIL_QUEUE)).map((j) => j.state)).toEqual(['failed']);
  });
});
