// The worker service: runs jobs only, never serves HTTP (docs/architecture.md §1).
// On Render's free plan the API runs the same jobs itself (RUN_WORKER_IN_API).
import { ConsoleLogger, Logger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { assertOrderConfig } from './config.js';
import { createStorage } from './files/storage.js';
import { startWorkers } from './jobs/workers.js';
import { BossService } from './notifications/boss.service.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { OutboxService } from './notifications/outbox.service.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { PrismaService } from './prisma/prisma.service.js';

@Module({ imports: [PrismaModule, NotificationsModule] })
class WorkerModule {}

assertOrderConfig();

const app = await NestFactory.createApplicationContext(WorkerModule, {
  logger: new ConsoleLogger({ json: process.env.NODE_ENV === 'production' }),
});
app.enableShutdownHooks();

await startWorkers({ prisma: app.get(PrismaService), boss: await app.get(BossService).get(), storage: createStorage(), outbox: app.get(OutboxService) });

new Logger('Worker').log('Worker started');
