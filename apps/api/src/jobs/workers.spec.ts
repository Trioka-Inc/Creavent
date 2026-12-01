import { InProcessWorker } from './workers.js';

// The API with RUN_WORKER_IN_API=true while the database is down at start:
// it serves at once and attaches the workers when the database answers.
describe('InProcessWorker', () => {
  const pgBoss = () => ({ work: vi.fn(), schedule: vi.fn(), unschedule: vi.fn(), findJobs: vi.fn().mockResolvedValue([]), send: vi.fn() });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv('RUN_WORKER_IN_API', 'true');
    vi.stubEnv('EMAIL_DRIVER', 'log');
    vi.stubEnv('R2_BACKUPS_BUCKET', '');
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('starts without waiting for the database, then attaches the workers once it answers', async () => {
    const boss = pgBoss();
    const get = vi.fn().mockRejectedValueOnce(new Error('connect ECONNREFUSED')).mockRejectedValueOnce(new Error('connect ECONNREFUSED')).mockResolvedValue(boss);
    const worker = new InProcessWorker({} as never, { get } as never, {} as never, {} as never);

    await worker.onApplicationBootstrap();
    expect(boss.work).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(60_000);

    expect(get).toHaveBeenCalledTimes(3);
    expect(boss.work).toHaveBeenCalled();
  });

  it('stops trying when the API shuts down', async () => {
    const get = vi.fn().mockRejectedValue(new Error('connect ECONNREFUSED'));
    const worker = new InProcessWorker({} as never, { get } as never, {} as never, {} as never);

    await worker.onApplicationBootstrap();
    worker.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(600_000);

    expect(get).toHaveBeenCalledTimes(1);
  });

  it('still refuses to start with no way to send email', async () => {
    vi.stubEnv('EMAIL_DRIVER', '');
    vi.stubEnv('RESEND_API_KEY', '');
    const worker = new InProcessWorker({} as never, { get: vi.fn() } as never, {} as never, {} as never);

    await expect(worker.onApplicationBootstrap()).rejects.toThrow('Set RESEND_API_KEY');
  });
});
