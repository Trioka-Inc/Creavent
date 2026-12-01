import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { assertOrderConfig } from './config.js';
import { setupApp } from './setup-app.js';

async function bootstrap() {
  assertOrderConfig();
  // JSON lines in production, readable text in development. Set here rather
  // than in setupApp() so tests can turn logging off.
  const app = await NestFactory.create(AppModule, {
    logger: new ConsoleLogger({ json: process.env.NODE_ENV === 'production' }),
  });
  setupApp(app);
  // Stops pg-boss cleanly when the host stops the API (it may run the jobs too).
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3001);
}
await bootstrap();
