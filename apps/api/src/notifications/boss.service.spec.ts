import { BossService } from './boss.service.js';

// A stand-in for pg-boss whose first start fails, as with the database down.
const made = vi.hoisted(() => ({ starts: 0, stopped: 0 }));
vi.mock('pg-boss', () => ({
  PgBoss: class {
    on() {}
    async start() {
      made.starts += 1;
      if (made.starts === 1) throw new Error('connect ECONNREFUSED');
    }
    async createQueue() {}
    async stop() {
      made.stopped += 1;
    }
  },
}));

describe('BossService', () => {
  it('starts again after a failed start instead of keeping the failure', async () => {
    const boss = new BossService('postgresql://localhost/creavent');

    await expect(boss.get()).rejects.toThrow('ECONNREFUSED');
    await expect(boss.get()).resolves.toBeDefined();
    expect(made.starts).toBe(2);
    expect(made.stopped).toBe(1);
  });
});
